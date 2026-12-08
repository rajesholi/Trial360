-- Part 37a — Sign360 on its own, with signers from other organisations (docs/part37-plan.md D180–D187).
--
-- * A request belongs to the sender's organisation; the study is optional (D181).
-- * Signers are members of the sender's organisation or external people, invited by e-mail (D183). An external
--   signer is resolved by e-mail address to their own Trial360 account (created by the server when there is none);
--   they see only the requests they are asked to sign (D184).
-- * Sign360 is its own module (D180): its functions no longer write TMF360's audit_trail — sign_events is Sign360's
--   audit trail — and sign_requests no longer has a foreign key into intake_items. TMF360 records the hand-off itself.

------------------------------------------------------------------------------
-- 1. Columns and tables
------------------------------------------------------------------------------

alter table sign_requests alter column study_id drop not null;
alter table sign_requests alter column study_code drop not null;
alter table sign_requests drop constraint if exists sign_requests_intake_item_id_fkey;
alter table sign_requests add column if not exists handoff text not null default 'none' check (handoff in ('none', 'tmf360'));
alter table sign_requests drop constraint if exists sign_requests_site_needs_study;
alter table sign_requests add constraint sign_requests_site_needs_study check (study_site_id is null or study_id is not null);

alter table sign_signers add column if not exists kind text not null default 'member' check (kind in ('member', 'external'));
alter table sign_signers add column if not exists identity_basis text check (identity_basis is null or length(trim(identity_basis)) between 3 and 500);
alter table sign_signers drop constraint if exists sign_signers_external_identity;
alter table sign_signers add constraint sign_signers_external_identity check (kind = 'member' or identity_basis is not null);

alter table sign_events drop constraint if exists sign_events_event_check;
alter table sign_events add constraint sign_events_event_check
  check (event in ('created', 'sent', 'invited', 'accepted', 'viewed', 'signed', 'declined', 'voided', 'completed', 'filed'));

-- Single-use invitation links for external signers who have no password yet. Only the SHA-256 of the token is kept.
create table if not exists sign_invitations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  request_id uuid not null references sign_requests(id),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  used_at timestamptz
);
create index if not exists sign_invitations_user on sign_invitations (user_id);
alter table sign_invitations enable row level security;   -- no policies: service role only
revoke all on sign_invitations from anon, authenticated;

------------------------------------------------------------------------------
-- 2. Access (D184): the sender's organisation (sender, administrators), or the signer themselves
------------------------------------------------------------------------------

create or replace function sign360_can_see(p_request uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from sign_requests r
    where r.id = p_request
      and (
        exists (select 1 from sign_signers s where s.request_id = r.id and s.user_id = auth.uid())
        or (r.org_id = current_org_id()
            and (r.study_id is null or can_access_study_id(r.study_id))
            and (r.created_by = auth.uid() or has_org_permission(r.org_id, 'manage_roles')))
      )
  )
$$;

-- Server only: the account for an e-mail address, if there is one.
create or replace function sign360_user_by_email(p_email text) returns uuid
language sql stable security definer set search_path = public, auth as $$
  select id from auth.users where lower(email) = lower(trim(p_email)) order by created_at limit 1
$$;
revoke all on function sign360_user_by_email(text) from public, anon, authenticated;

-- Members who may be asked to sign: with a study, its users with access; without, the organisation's active users.
create or replace function sign360_signer_candidates(p_study uuid default null)
returns table (user_id uuid, name text, email text, role text)
language plpgsql stable security definer set search_path = public as $$
declare
  s studies;
  v_org uuid := current_org_id();
begin
  if p_study is not null then
    select * into s from studies where id = p_study;
    if not found or not can_access_study_id(p_study) then raise exception 'Not found' using errcode = '42501'; end if;
    v_org := s.org_id;
  end if;
  if v_org is null then raise exception 'Not found' using errcode = '42501'; end if;
  return query
    select distinct on (ur.user_id) ur.user_id, coalesce(nullif(trim(ur.full_name), ''), ur.email), ur.email, ur.role
    from user_roles ur
    where ur.org_id = v_org and ur.is_active and ur.user_id is not null
      and (p_study is null or can_access_study(ur.user_id, s.study_id, s.org_id))
    order by ur.user_id;
end;
$$;

------------------------------------------------------------------------------
-- 3. Create: optional study, member and external signers
------------------------------------------------------------------------------

-- p_signers: [{ user_id, meaning, position }] for members, or
--            [{ email, name, identity_basis, meaning, position }] for external signers (the server has made sure an
--            account exists for the address). An address that belongs to an active member is treated as a member.
create or replace function sign360_create_request(
  p_study uuid, p_title text, p_message text, p_artifact_num text, p_site uuid,
  p_source_path text, p_source_name text, p_source_hash text, p_source_size bigint, p_page_count int,
  p_signers jsonb, p_fields jsonb
) returns uuid
language plpgsql security definer set search_path = public, auth as $$
declare
  s studies;
  v_org uuid;
  v_id uuid := gen_random_uuid();
  v_signer jsonb;
  v_field jsonb;
  v_ids uuid[] := '{}';
  v_user uuid;
  v_cand record;
  v_idx int;
  v_kind text;
  v_name text;
  v_email text;
begin
  if p_study is not null then
    select * into s from studies where id = p_study;
    if not found or not can_access_study_id(p_study) then raise exception 'Not found' using errcode = '42501'; end if;
    v_org := s.org_id;
    if coalesce(s.lifecycle_status, '') in ('Closed', 'Archived') then raise exception 'This study is closed; nothing new can be signed in it'; end if;
  else
    v_org := current_org_id();
    if v_org is null then raise exception 'Not found' using errcode = '42501'; end if;
    if p_site is not null then raise exception 'A site can only be given for a request linked to a study'; end if;
  end if;
  if not has_org_permission(v_org, 'upload_document') then
    raise exception 'Your role does not allow sending documents for signature' using errcode = '42501';
  end if;
  if p_source_path is distinct from v_org::text || '/sign360/' || lower(p_source_hash) || '.pdf' then
    raise exception 'The PDF must be stored at <organisation>/sign360/<sha256>.pdf';
  end if;
  if p_site is not null and not exists (select 1 from study_sites where id = p_site and study_id = s.id) then
    raise exception 'That site is not part of this study';
  end if;
  if jsonb_typeof(p_signers) <> 'array' or jsonb_array_length(p_signers) not between 1 and 20 then raise exception 'Add between 1 and 20 signers'; end if;
  if jsonb_typeof(p_fields) <> 'array' then raise exception 'Fields must be a list'; end if;

  perform set_config('app.sign360', 'on', true);
  insert into sign_requests (id, org_id, study_id, study_code, title, message, artifact_num, study_site_id, source_path, source_name,
                             source_hash, source_size, page_count, created_by)
  values (v_id, v_org, s.id, s.study_id, trim(p_title), nullif(trim(coalesce(p_message, '')), ''), nullif(trim(coalesce(p_artifact_num, '')), ''),
          p_site, p_source_path, trim(p_source_name), lower(p_source_hash), p_source_size, p_page_count, auth.uid());

  for v_signer in select * from jsonb_array_elements(p_signers) loop
    v_user := null; v_kind := 'member';
    if v_signer ? 'email' then
      v_user := sign360_user_by_email(v_signer ->> 'email');
      if v_user is null then raise exception 'No account for %; send the request through Sign360', v_signer ->> 'email'; end if;
    else
      v_user := (v_signer ->> 'user_id')::uuid;
    end if;
    if v_user = any(v_ids) then raise exception 'Each person can sign a request only once'; end if;

    select * into v_cand from sign360_signer_candidates(s.id) c where c.user_id = v_user;
    if found then
      v_name := v_cand.name; v_email := v_cand.email;
    elsif v_signer ? 'email' then
      if exists (select 1 from user_roles where user_id = v_user and org_id = v_org and is_active) then
        raise exception '% belongs to your organisation but has no access to this study', v_signer ->> 'email';
      end if;
      if length(trim(coalesce(v_signer ->> 'identity_basis', ''))) < 3 then
        raise exception 'Say how you know % is the right person (for example: PI of site 104 per the 1572)', v_signer ->> 'email';
      end if;
      if length(trim(coalesce(v_signer ->> 'name', ''))) < 2 then raise exception 'Give the full name of %', v_signer ->> 'email'; end if;
      v_kind := 'external';
      v_name := trim(v_signer ->> 'name');
      select email into v_email from auth.users where id = v_user;
    else
      raise exception 'A signer from your organisation must be an active user with access to this study';
    end if;

    insert into sign_signers (org_id, request_id, user_id, signer_name, signer_email, meaning, position, kind, identity_basis)
    values (v_org, v_id, v_user, v_name, v_email, trim(v_signer ->> 'meaning'), (v_signer ->> 'position')::int, v_kind,
            case when v_kind = 'external' then trim(v_signer ->> 'identity_basis') end);
    v_ids := v_ids || v_user;
  end loop;

  for v_field in select * from jsonb_array_elements(p_fields) loop
    v_idx := (v_field ->> 'signer_index')::int;
    if v_idx is null or v_idx < 0 or v_idx >= array_length(v_ids, 1) then raise exception 'A signature field belongs to an unknown signer'; end if;
    if (v_field ->> 'page')::int > p_page_count then raise exception 'A signature field is on a page the document does not have'; end if;
    insert into sign_fields (org_id, request_id, signer_id, page, x, y, w, h)
    select v_org, v_id, ss.id, (v_field ->> 'page')::int, (v_field ->> 'x')::numeric, (v_field ->> 'y')::numeric,
           (v_field ->> 'w')::numeric, (v_field ->> 'h')::numeric
    from sign_signers ss where ss.request_id = v_id and ss.user_id = v_ids[v_idx + 1];
  end loop;
  perform set_config('app.sign360', 'off', true);

  insert into sign_events (request_id, event, detail)
  values (v_id, 'created', format('%s (%s pages, sha256 %s), %s signer(s)%s', trim(p_source_name), p_page_count, lower(p_source_hash),
          array_length(v_ids, 1), case when s.id is not null then ', study ' || s.study_id else '' end));
  return v_id;
end;
$$;

------------------------------------------------------------------------------
-- 4. Sign, decline, void, complete — as Part 36a, without writes to TMF360's audit_trail (sign_events is the record)
------------------------------------------------------------------------------

create or replace function sign360_sign(p_request uuid, p_reauth uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  r sign_requests;
  sg sign_signers;
  v_at timestamptz := now();
  v_hash text;
  v_left int;
begin
  select * into r from sign_requests where id = p_request for update;
  if not found or not sign360_can_see(p_request) then raise exception 'Not found' using errcode = '42501'; end if;
  if r.status <> 'in_progress' then raise exception 'This request is %; it can no longer be signed', replace(r.status, '_', ' '); end if;
  if not r.source_verified then raise exception 'The document has not passed its integrity check yet'; end if;
  select * into sg from sign_signers where request_id = r.id and user_id = auth.uid();
  if not found then raise exception 'You are not a signer of this request' using errcode = '42501'; end if;
  if sg.status <> 'pending' then raise exception 'You have already % this request', sg.status; end if;
  if sg.position <> sign360_turn(r.id) then raise exception 'It is not your turn yet: earlier signers must sign first'; end if;

  update reauth_proofs set used_at = now()
    where id = p_reauth and user_id = auth.uid() and purpose = 'sign360_signature' and used_at is null and expires_at > now();
  if not found then raise exception 'Re-enter your password to sign' using errcode = '42501'; end if;

  v_hash := encode(digest(concat_ws('|', r.id::text, r.source_hash, sg.user_id::text, sg.meaning, v_at::text), 'sha256'), 'hex');
  perform set_config('app.sign360', 'on', true);
  update sign_signers set status = 'signed', signed_at = v_at, signature_hash = v_hash where id = sg.id;
  perform set_config('app.sign360', 'off', true);
  insert into sign_events (request_id, event, detail)
  values (r.id, 'signed', format('%s <%s>%s, meaning "%s", signature sha256 %s', sg.signer_name, sg.signer_email,
          case when sg.kind = 'external' then ' (external)' else '' end, sg.meaning, v_hash));
  select count(*) into v_left from sign_signers where request_id = r.id and status = 'pending';
  return jsonb_build_object('signed_at', v_at, 'signature_hash', v_hash, 'remaining', v_left);
end;
$$;

create or replace function sign360_decline(p_request uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  r sign_requests;
  sg sign_signers;
begin
  select * into r from sign_requests where id = p_request for update;
  if not found or not sign360_can_see(p_request) then raise exception 'Not found' using errcode = '42501'; end if;
  if r.status <> 'in_progress' then raise exception 'This request is already %', r.status; end if;
  select * into sg from sign_signers where request_id = r.id and user_id = auth.uid() and status = 'pending';
  if not found then raise exception 'Only a signer who has not signed yet can decline' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Give a reason for declining'; end if;
  perform set_config('app.sign360', 'on', true);
  update sign_signers set status = 'declined', decline_reason = trim(p_reason) where id = sg.id;
  update sign_requests set status = 'declined', closed_by = auth.uid(), closed_at = now(), closed_reason = trim(p_reason) where id = r.id;
  perform set_config('app.sign360', 'off', true);
  insert into sign_events (request_id, event, detail) values (r.id, 'declined', format('%s: %s', sg.signer_name, trim(p_reason)));
end;
$$;

create or replace function sign360_void(p_request uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  r sign_requests;
begin
  select * into r from sign_requests where id = p_request for update;
  if not found or not sign360_can_see(p_request) then raise exception 'Not found' using errcode = '42501'; end if;
  if r.created_by <> auth.uid() and not (r.org_id = current_org_id() and has_org_permission(r.org_id, 'manage_roles')) then
    raise exception 'Only the sender or an administrator can void a request' using errcode = '42501';
  end if;
  if r.status <> 'in_progress' then raise exception 'This request is already %', r.status; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Give a reason for voiding'; end if;
  perform set_config('app.sign360', 'on', true);
  update sign_requests set status = 'voided', closed_by = auth.uid(), closed_at = now(), closed_reason = trim(p_reason) where id = r.id;
  perform set_config('app.sign360', 'off', true);
  insert into sign_events (request_id, event, detail) values (r.id, 'voided', trim(p_reason));
end;
$$;

-- Server only. p_intake is TMF360's intake item when the signed copy was handed to a linked study, else null.
create or replace function sign360_complete(p_request uuid, p_final_path text, p_final_hash text, p_final_size bigint, p_intake uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  r sign_requests;
begin
  select * into r from sign_requests where id = p_request for update;
  if not found then raise exception 'Not found'; end if;
  if r.status <> 'in_progress' then raise exception 'This request is already %', r.status; end if;
  if exists (select 1 from sign_signers where request_id = r.id and status <> 'signed') then raise exception 'Not every signer has signed'; end if;
  update sign_requests set status = 'completed', completed_at = now(), final_path = p_final_path, final_hash = lower(p_final_hash),
         final_size = p_final_size, intake_item_id = p_intake, handoff = case when p_intake is null then 'none' else 'tmf360' end
   where id = r.id;
  insert into sign_events (request_id, event, detail) values (r.id, 'completed', format('signed copy sha256 %s (%s bytes)', lower(p_final_hash), p_final_size));
  if p_intake is not null then
    insert into sign_events (request_id, event, detail) values (r.id, 'filed', format('Sent to TMF360 Document Intake (item %s) in study %s', p_intake, r.study_code));
  end if;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array['sign360_signer_candidates(uuid)', 'sign360_create_request(uuid,text,text,text,uuid,text,text,text,bigint,int,jsonb,jsonb)',
                           'sign360_sign(uuid,uuid)', 'sign360_decline(uuid,text)', 'sign360_void(uuid,text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
revoke all on function sign360_complete(uuid,text,text,bigint,uuid) from public, anon, authenticated;
