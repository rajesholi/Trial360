-- Part 36a — Sign360: electronic signatures for clinical-trial documents (docs/part36-plan.md D170–D178).
--
-- A sender uploads a PDF, names the signers (TMF360 users with access to the study), the meaning of each signature,
-- the signing order and where each signature goes. Each signer signs with a password re-check (single-use
-- reauth_proofs row, purpose 'sign360_signature'). When the last signer signs, the server stamps the PDF, appends a
-- certificate of completion, stores it and creates a Document Intake item (source 'sign360').
--
-- Users can only READ sign_* rows; every change goes through the functions below (security definer), which check
-- access, state and order, stamp server time and write the hash-chained event log. Nothing is ever deleted: requests
-- end as completed, declined or voided.

------------------------------------------------------------------------------
-- 1. Tables
------------------------------------------------------------------------------

create table if not exists sign_requests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  study_id uuid not null references studies(id),
  study_code text not null,
  title text not null check (length(trim(title)) between 2 and 300),
  message text check (message is null or length(message) <= 4000),
  artifact_num text check (artifact_num is null or artifact_num ~ '^\d\d\.\d\d\.\d\d$'),
  study_site_id uuid references study_sites(id),
  source_path text not null,
  source_name text not null check (length(source_name) between 1 and 300),
  source_hash text not null check (source_hash ~ '^[0-9a-f]{64}$'),
  source_size bigint not null check (source_size > 0),
  page_count int not null check (page_count between 1 and 2000),
  source_verified boolean not null default false,
  status text not null default 'in_progress' check (status in ('in_progress', 'completed', 'declined', 'voided')),
  final_path text,
  final_hash text check (final_hash is null or final_hash ~ '^[0-9a-f]{64}$'),
  final_size bigint,
  intake_item_id uuid references intake_items(id),
  completed_at timestamptz,
  closed_by uuid,
  closed_at timestamptz,
  closed_reason text,
  created_by uuid not null,
  created_at timestamptz not null default now()
);
create index if not exists sign_requests_study on sign_requests (study_id, created_at desc);

create table if not exists sign_signers (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  request_id uuid not null references sign_requests(id),
  user_id uuid not null,
  signer_name text not null,
  signer_email text not null,
  meaning text not null check (length(trim(meaning)) between 3 and 200),
  position int not null check (position between 1 and 20),
  status text not null default 'pending' check (status in ('pending', 'signed', 'declined')),
  signed_at timestamptz,
  signature_hash text,
  decline_reason text,
  created_at timestamptz not null default now(),
  unique (request_id, user_id)
);
create index if not exists sign_signers_user on sign_signers (user_id, status);

create table if not exists sign_fields (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  request_id uuid not null references sign_requests(id),
  signer_id uuid not null references sign_signers(id),
  page int not null check (page >= 1),
  -- Position and size as fractions of the page, origin at the top left.
  x numeric not null check (x >= 0 and x < 1),
  y numeric not null check (y >= 0 and y < 1),
  w numeric not null check (w > 0 and w <= 1),
  h numeric not null check (h > 0 and h <= 1),
  created_at timestamptz not null default now(),
  check (x + w <= 1.0001 and y + h <= 1.0001)
);
create index if not exists sign_fields_request on sign_fields (request_id);

create table if not exists sign_events (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  request_id uuid not null references sign_requests(id),
  sequence_no bigint not null,
  prev_hash text not null,
  record_hash text not null,
  event text not null check (event in ('created', 'sent', 'viewed', 'signed', 'declined', 'voided', 'completed', 'filed')),
  actor_id uuid,
  actor_email text,
  detail text,
  created_at timestamptz not null default now()
);
create index if not exists sign_events_request on sign_events (request_id, sequence_no);
create sequence if not exists sign_events_seq;

------------------------------------------------------------------------------
-- 2. Event log: hash chain per request, server time, append-only (as isf_audit_trail)
------------------------------------------------------------------------------

create or replace function sign_event_content(r sign_events) returns text
language sql stable set search_path = public as $$
  select concat_ws('|', r.sequence_no::text, r.prev_hash, r.org_id::text, r.request_id::text, r.event,
    coalesce(r.actor_id::text, ''), coalesce(r.actor_email, ''), coalesce(r.detail, ''), r.created_at::text)
$$;

create or replace function sign_events_chain() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
begin
  new.created_at := now();
  if auth.uid() is not null then
    new.actor_id := auth.uid();
    new.actor_email := coalesce(jwt_email(), new.actor_email);
  end if;
  select org_id into new.org_id from sign_requests where id = new.request_id;
  perform pg_advisory_xact_lock(hashtext('sign_events:' || new.request_id::text));
  select record_hash into new.prev_hash from sign_events where request_id = new.request_id order by sequence_no desc limit 1;
  new.prev_hash := coalesce(new.prev_hash, 'GENESIS');
  new.sequence_no := nextval('sign_events_seq');
  new.record_hash := encode(digest(sign_event_content(new), 'sha256'), 'hex');
  return new;
end;
$$;
drop trigger if exists sign_events_chain on sign_events;
create trigger sign_events_chain before insert on sign_events for each row execute function sign_events_chain();

-- Append-only. Deletes only without a user session (test cleanup); updates never.
create or replace function sign_append_only() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' and auth.uid() is null then return old; end if;
  raise exception '% is append-only: % is not allowed', tg_table_name, tg_op;
end;
$$;
drop trigger if exists sign_events_append_only on sign_events;
create trigger sign_events_append_only before update or delete on sign_events for each row execute function sign_append_only();

-- Requests, signers and fields change only inside the Sign360 functions (flag app.sign360), never by direct writes.
create or replace function sign_rows_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.uid() is null then
    if tg_op = 'DELETE' then return old; end if;   -- service role: test cleanup
    return new;                                     -- service role: completion by the server
  end if;
  if coalesce(current_setting('app.sign360', true), '') <> 'on' then
    raise exception 'Sign360 records change only through Sign360 actions';
  end if;
  if tg_op = 'DELETE' then raise exception 'Sign360 records are never deleted'; end if;
  return new;
end;
$$;
do $$
declare t text;
begin
  foreach t in array array['sign_requests', 'sign_signers', 'sign_fields'] loop
    execute format('drop trigger if exists %I on %I', t || '_guard', t);
    execute format('create trigger %I before insert or update or delete on %I for each row execute function sign_rows_guard()', t || '_guard', t);
  end loop;
end $$;

create or replace function verify_sign360_events(p_request uuid)
returns table (row_sequence_no bigint, is_valid boolean)
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_prev text := 'GENESIS';
  r sign_events;
begin
  if auth.uid() is not null and not sign360_can_see(p_request) then raise exception 'Not found' using errcode = '42501'; end if;
  for r in select * from sign_events where request_id = p_request order by sequence_no loop
    row_sequence_no := r.sequence_no;
    is_valid := r.prev_hash = v_prev and r.record_hash = encode(digest(sign_event_content(r), 'sha256'), 'hex');
    return next;
    v_prev := r.record_hash;
  end loop;
end;
$$;

------------------------------------------------------------------------------
-- 3. Access (D171): sender, signers and organisation administrators, always with study access
------------------------------------------------------------------------------

create or replace function sign360_can_see(p_request uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from sign_requests r
    where r.id = p_request
      and r.org_id = current_org_id()
      and can_access_study_id(r.study_id)
      and (r.created_by = auth.uid()
           or exists (select 1 from sign_signers s where s.request_id = r.id and s.user_id = auth.uid())
           or has_org_permission(r.org_id, 'manage_roles'))
  )
$$;

alter table sign_requests enable row level security;
alter table sign_signers enable row level security;
alter table sign_fields enable row level security;
alter table sign_events enable row level security;
drop policy if exists "sign360 read requests" on sign_requests;
create policy "sign360 read requests" on sign_requests for select using (sign360_can_see(id));
drop policy if exists "sign360 read signers" on sign_signers;
create policy "sign360 read signers" on sign_signers for select using (sign360_can_see(request_id));
drop policy if exists "sign360 read fields" on sign_fields;
create policy "sign360 read fields" on sign_fields for select using (sign360_can_see(request_id));
drop policy if exists "sign360 read events" on sign_events;
create policy "sign360 read events" on sign_events for select using (sign360_can_see(request_id));
revoke insert, update, delete, truncate on sign_requests, sign_signers, sign_fields, sign_events from anon, authenticated;

------------------------------------------------------------------------------
-- 4. Actions
------------------------------------------------------------------------------

-- People who may be asked to sign in a study: active users of the study's organisation with access to it.
create or replace function sign360_signer_candidates(p_study uuid)
returns table (user_id uuid, name text, email text, role text)
language plpgsql stable security definer set search_path = public as $$
declare
  s studies;
begin
  select * into s from studies where id = p_study;
  if not found or not can_access_study_id(p_study) then raise exception 'Not found' using errcode = '42501'; end if;
  return query
    select distinct on (ur.user_id) ur.user_id, coalesce(nullif(trim(ur.full_name), ''), ur.email), ur.email, ur.role
    from user_roles ur
    where ur.org_id = s.org_id and ur.is_active and ur.user_id is not null
      and can_access_study(ur.user_id, s.study_id, s.org_id)
    order by ur.user_id;
end;
$$;

create or replace function sign360_create_request(
  p_study uuid, p_title text, p_message text, p_artifact_num text, p_site uuid,
  p_source_path text, p_source_name text, p_source_hash text, p_source_size bigint, p_page_count int,
  p_signers jsonb, p_fields jsonb
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  s studies;
  v_id uuid := gen_random_uuid();
  v_signer jsonb;
  v_field jsonb;
  v_ids uuid[] := '{}';
  v_user uuid;
  v_cand record;
  v_signer_id uuid;
  v_idx int;
begin
  select * into s from studies where id = p_study;
  if not found or not can_access_study_id(p_study) then raise exception 'Not found' using errcode = '42501'; end if;
  if not has_org_permission(s.org_id, 'upload_document') then
    raise exception 'Your role does not allow sending documents for signature' using errcode = '42501';
  end if;
  if coalesce(s.lifecycle_status, '') in ('Closed', 'Archived') then raise exception 'This study is closed; nothing new can be signed in it'; end if;
  if p_source_path is distinct from s.org_id::text || '/sign360/' || lower(p_source_hash) || '.pdf' then
    raise exception 'The PDF must be stored at <organisation>/sign360/<sha256>.pdf';
  end if;
  if p_site is not null and not exists (select 1 from study_sites where id = p_site and study_id = s.id) then
    raise exception 'That site is not part of this study';
  end if;
  if jsonb_typeof(p_signers) <> 'array' or jsonb_array_length(p_signers) not between 1 and 20 then
    raise exception 'Add between 1 and 20 signers';
  end if;
  if jsonb_typeof(p_fields) <> 'array' then raise exception 'Fields must be a list'; end if;

  perform set_config('app.sign360', 'on', true);
  insert into sign_requests (id, org_id, study_id, study_code, title, message, artifact_num, study_site_id, source_path, source_name,
                             source_hash, source_size, page_count, created_by)
  values (v_id, s.org_id, s.id, s.study_id, trim(p_title), nullif(trim(coalesce(p_message, '')), ''), nullif(trim(coalesce(p_artifact_num, '')), ''),
          p_site, p_source_path, trim(p_source_name), lower(p_source_hash), p_source_size, p_page_count, auth.uid());

  for v_signer in select * from jsonb_array_elements(p_signers) loop
    v_user := (v_signer ->> 'user_id')::uuid;
    if v_user = any(v_ids) then raise exception 'Each person can sign a request only once'; end if;
    select * into v_cand from sign360_signer_candidates(s.id) c where c.user_id = v_user;
    if not found then raise exception 'A signer must be an active user with access to this study'; end if;
    insert into sign_signers (org_id, request_id, user_id, signer_name, signer_email, meaning, position)
    values (s.org_id, v_id, v_user, v_cand.name, v_cand.email, trim(v_signer ->> 'meaning'), (v_signer ->> 'position')::int)
    returning id into v_signer_id;
    v_ids := v_ids || v_user;
  end loop;

  for v_field in select * from jsonb_array_elements(p_fields) loop
    v_idx := (v_field ->> 'signer_index')::int;
    if v_idx is null or v_idx < 0 or v_idx >= array_length(v_ids, 1) then raise exception 'A signature field belongs to an unknown signer'; end if;
    if (v_field ->> 'page')::int > p_page_count then raise exception 'A signature field is on a page the document does not have'; end if;
    insert into sign_fields (org_id, request_id, signer_id, page, x, y, w, h)
    select s.org_id, v_id, ss.id, (v_field ->> 'page')::int, (v_field ->> 'x')::numeric, (v_field ->> 'y')::numeric,
           (v_field ->> 'w')::numeric, (v_field ->> 'h')::numeric
    from sign_signers ss where ss.request_id = v_id and ss.user_id = v_ids[v_idx + 1];
  end loop;
  perform set_config('app.sign360', 'off', true);

  insert into sign_events (request_id, event, detail)
  values (v_id, 'created', format('%s (%s pages, sha256 %s), %s signer(s)', trim(p_source_name), p_page_count, lower(p_source_hash), array_length(v_ids, 1)));
  insert into audit_trail (user_id, user_email, org_id, action, study_id, field_changed, new_value, document_name)
  values (auth.uid(), coalesce(jwt_email(), 'system'), s.org_id, 'Sign360 request created', s.study_id, 'sign360', v_id::text, trim(p_title));
  return v_id;
end;
$$;

-- The open signers whose turn it is (lowest open position; equal positions sign in parallel).
create or replace function sign360_turn(p_request uuid) returns int
language sql stable security definer set search_path = public as $$
  select min(position) from sign_signers where request_id = p_request and status = 'pending'
$$;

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
  values (r.id, 'signed', format('%s <%s>, meaning "%s", signature sha256 %s', sg.signer_name, sg.signer_email, sg.meaning, v_hash));
  insert into audit_trail (user_id, user_email, org_id, action, study_id, field_changed, new_value, signature_reason, document_name)
  values (auth.uid(), coalesce(jwt_email(), sg.signer_email), r.org_id, 'Sign360 document signed (electronic signature)', r.study_code, 'sign360',
          format('request %s, source sha256 %s', r.id, r.source_hash), sg.meaning, r.title);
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
  insert into audit_trail (user_id, user_email, org_id, action, study_id, field_changed, new_value, signature_reason, document_name)
  values (auth.uid(), coalesce(jwt_email(), sg.signer_email), r.org_id, 'Sign360 request declined', r.study_code, 'sign360', r.id::text, trim(p_reason), r.title);
end;
$$;

create or replace function sign360_void(p_request uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  r sign_requests;
begin
  select * into r from sign_requests where id = p_request for update;
  if not found or not sign360_can_see(p_request) then raise exception 'Not found' using errcode = '42501'; end if;
  if r.created_by <> auth.uid() and not has_org_permission(r.org_id, 'manage_roles') then
    raise exception 'Only the sender or an administrator can void a request' using errcode = '42501';
  end if;
  if r.status <> 'in_progress' then raise exception 'This request is already %', r.status; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Give a reason for voiding'; end if;
  perform set_config('app.sign360', 'on', true);
  update sign_requests set status = 'voided', closed_by = auth.uid(), closed_at = now(), closed_reason = trim(p_reason) where id = r.id;
  perform set_config('app.sign360', 'off', true);
  insert into sign_events (request_id, event, detail) values (r.id, 'voided', trim(p_reason));
  insert into audit_trail (user_id, user_email, org_id, action, study_id, field_changed, new_value, signature_reason, document_name)
  values (auth.uid(), coalesce(jwt_email(), 'system'), r.org_id, 'Sign360 request voided', r.study_code, 'sign360', r.id::text, trim(p_reason), r.title);
end;
$$;

-- Server only (service role), after it stamped and stored the signed copy and created the intake item.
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
         final_size = p_final_size, intake_item_id = p_intake where id = r.id;
  insert into sign_events (request_id, event, detail) values (r.id, 'completed', format('signed copy sha256 %s (%s bytes)', lower(p_final_hash), p_final_size));
  insert into sign_events (request_id, event, detail) values (r.id, 'filed', format('Document Intake item %s in study %s', p_intake, r.study_code));
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'sign360_signer_candidates(uuid)',
    'sign360_create_request(uuid,text,text,text,uuid,text,text,text,bigint,int,jsonb,jsonb)',
    'sign360_sign(uuid,uuid)', 'sign360_decline(uuid,text)', 'sign360_void(uuid,text)', 'verify_sign360_events(uuid)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
revoke all on function sign360_complete(uuid,text,text,bigint,uuid) from public, anon, authenticated;
revoke all on function sign360_turn(uuid) from public, anon;
grant execute on function sign360_turn(uuid) to authenticated;
grant execute on function sign360_can_see(uuid) to authenticated;

------------------------------------------------------------------------------
-- 5. Hand-off and notifications
------------------------------------------------------------------------------

alter table intake_items drop constraint if exists intake_items_source_check;
alter table intake_items add constraint intake_items_source_check check (source in ('upload', 'email', 'signpost', 'template', 'api', 'sign360'));

alter table user_notifications drop constraint if exists user_notifications_kind_check;
alter table user_notifications add constraint user_notifications_kind_check
  check (kind in ('task_overdue', 'export_ready', 'export_failed', 'account_locked', 'release', 'signature_request', 'signature_update'));
