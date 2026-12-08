-- ISF Phase 6c: inspector and monitor link (docs/isf/phase6c-plan.md, ISF-D25 to ISF-D36).
--
-- * The PI or ISF owner creates a time-limited, read-only link for one visitor (Monitor, Auditor, Regulatory inspector).
--   Visitors have no account: the link token and the access code are stored only as SHA-256 (isf_inspection_secrets,
--   service role only). The API checks both on every call through isf_inspection_auth(); every visitor read goes
--   through the security-definer functions below, where the scope is enforced (isf_inspection_in_scope).
-- * Scope: the whole ISF or chosen zones/sections; Approved records (Under Review only if ticked); archived records
--   never. Restricted sections (isf_restricted_sections) stay hidden unless the PI includes them with a reason and a
--   password re-check (an isf_signature_events row). Placeholders are always listed (ISF-D30).
-- * isf_inspection_activity: append-only log of logins, views, searches, downloads, requests. Session changes,
--   downloads and requests also go to the hash-chained isf_audit_trail (ISF-D26 as amended).
-- * ISF tables only (ISF-D02, ISF-D13): TMF360's inspection tables are not used.
begin;

------------------------------------------------------------------------------
-- 1. Tables
------------------------------------------------------------------------------
create table if not exists isf_inspection_sessions (
  id uuid primary key default gen_random_uuid(),
  index_id uuid not null references isf_indexes(id),
  org_id uuid not null references organizations(id),
  site_id uuid not null references sites(id),
  study_id uuid not null references studies(id),
  visitor_name text not null check (length(btrim(visitor_name)) between 2 and 200),
  visitor_email text check (visitor_email is null or (length(visitor_email) <= 320 and visitor_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  visitor_org text not null check (length(btrim(visitor_org)) between 2 and 200),
  visitor_type text not null check (visitor_type in ('Monitor', 'Auditor', 'Regulatory inspector')),
  purpose text not null check (length(btrim(purpose)) between 3 and 2000),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  scope_codes text[] not null default '{}',
  include_under_review boolean not null default false,
  include_versions boolean not null default false,
  include_audit boolean not null default false,
  include_restricted text[] not null default '{}',
  restricted_reason text,
  restricted_signature_id uuid references isf_signature_events(id),
  download_mode text not null default 'view_only' check (download_mode in ('view_only', 'watermark', 'original')),
  extra_record_ids uuid[] not null default '{}',
  link_emailed_at timestamptz,
  failed_attempts int not null default 0,
  locked_at timestamptz,
  last_seen_at timestamptz,
  ended_at timestamptz,
  ended_by uuid,
  ended_by_email text,
  end_reason text,
  change_reason text,
  created_by uuid not null,
  created_by_email text,
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  updated_by_email text,
  check (ends_at > starts_at),
  check (ends_at <= starts_at + interval '90 days'),
  check (array_to_string(scope_codes, ',') ~ '^(ISF_\d{2}(\.\d{2})?(,ISF_\d{2}(\.\d{2})?)*)?$'),
  check (array_to_string(include_restricted, ',') ~ '^(ISF_\d{2}\.\d{2}(,ISF_\d{2}\.\d{2})*)?$'),
  check (cardinality(include_restricted) = 0 or (restricted_reason is not null and restricted_signature_id is not null))
);
create index if not exists isf_inspection_sessions_index on isf_inspection_sessions (index_id, created_at desc);

create table if not exists isf_inspection_secrets (
  session_id uuid primary key references isf_inspection_sessions(id),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  code_hash text not null check (code_hash ~ '^[0-9a-f]{64}$')
);

create table if not exists isf_inspection_requests (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references isf_inspection_sessions(id),
  index_id uuid not null references isf_indexes(id),
  org_id uuid not null references organizations(id),
  site_id uuid not null references sites(id),
  study_id uuid not null references studies(id),
  kind text not null check (kind in ('document', 'clarification')),
  subject text not null check (length(btrim(subject)) between 3 and 300),
  detail text check (detail is null or length(detail) <= 4000),
  record_id uuid references isf_documents(id),
  status text not null default 'open' check (status in ('open', 'answered', 'closed')),
  response text check (response is null or length(response) <= 4000),
  response_record_id uuid references isf_documents(id),
  scope_extended boolean not null default false,
  responded_by uuid,
  responded_by_email text,
  responded_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists isf_inspection_requests_session on isf_inspection_requests (session_id, created_at);

create table if not exists isf_inspection_activity (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references isf_inspection_sessions(id),
  org_id uuid not null references organizations(id),
  site_id uuid not null references sites(id),
  study_id uuid not null references studies(id),
  kind text not null check (kind in ('login', 'failed_code', 'locked', 'index_view', 'search', 'view', 'page_view', 'download', 'request', 'audit_view', 'versions_view')),
  record_id uuid references isf_documents(id),
  detail jsonb not null default '{}'::jsonb,
  at timestamptz not null default now()
);
create index if not exists isf_inspection_activity_session on isf_inspection_activity (session_id, at desc);

-- Append-only: the secrets and the activity log. Sessions and requests change only through the functions below.
drop trigger if exists isf_inspection_activity_append_only on isf_inspection_activity;
create trigger isf_inspection_activity_append_only before update or delete on isf_inspection_activity
  for each row execute function append_only();
drop trigger if exists isf_inspection_secrets_append_only on isf_inspection_secrets;
create trigger isf_inspection_secrets_append_only before update or delete on isf_inspection_secrets
  for each row execute function append_only();
drop trigger if exists isf_inspection_sessions_no_delete on isf_inspection_sessions;
create trigger isf_inspection_sessions_no_delete before delete on isf_inspection_sessions for each row execute function isf_no_delete();
drop trigger if exists isf_inspection_requests_no_delete on isf_inspection_requests;
create trigger isf_inspection_requests_no_delete before delete on isf_inspection_requests for each row execute function isf_no_delete();

alter table isf_inspection_sessions enable row level security;
alter table isf_inspection_secrets enable row level security;   -- no policies: service role only
alter table isf_inspection_requests enable row level security;
alter table isf_inspection_activity enable row level security;
revoke all on isf_inspection_secrets from anon, authenticated;
revoke insert, update, delete, truncate on isf_inspection_sessions, isf_inspection_requests, isf_inspection_activity from anon, authenticated;

-- Everyone who can open this ISF can see its links, requests and what visitors looked at.
drop policy if exists "isf study people read inspection sessions" on isf_inspection_sessions;
create policy "isf study people read inspection sessions" on isf_inspection_sessions for select
  using (isf_can_access_study(org_id, study_id));
drop policy if exists "isf study people read inspection requests" on isf_inspection_requests;
create policy "isf study people read inspection requests" on isf_inspection_requests for select
  using (isf_can_access_study(org_id, study_id));
drop policy if exists "isf study people read inspection activity" on isf_inspection_activity;
create policy "isf study people read inspection activity" on isf_inspection_activity for select
  using (isf_can_access_study(org_id, study_id));

------------------------------------------------------------------------------
-- 2. Helpers
------------------------------------------------------------------------------
-- The caller is the study's PI (organisation role Investigator or PI).
create or replace function isf_is_pi(p_org_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from user_roles where user_id = auth.uid() and org_id = p_org_id and is_active and role in ('Investigator', 'PI'))
$$;

create or replace function isf_inspection_audit(s isf_inspection_sessions, p_action text, p_prev text, p_new text, p_reason text, p_record uuid default null)
returns void language sql security definer set search_path = public as $$
  insert into isf_audit_trail (org_id, site_id, study_id, document_id, action, previous_value, new_value, signature_reason, actor_email)
  values (s.org_id, s.site_id, s.study_id, p_record, p_action, p_prev, p_new, p_reason,
    -- With a user session the chain trigger stamps the user; for visitor events (service role) this names the visitor.
    case when auth.uid() is null then 'Visitor: ' || s.visitor_name || ' (' || s.visitor_type || ', ' || s.visitor_org || ')' end)
$$;
revoke all on function isf_inspection_audit(isf_inspection_sessions, text, text, text, text, uuid) from public, anon, authenticated;

------------------------------------------------------------------------------
-- 3. Site functions (signed-in PI or ISF owner)
------------------------------------------------------------------------------
-- ISF-D27/D29/D31/D32: creates a link. The API generates the token and code and passes only their hashes.
-- Including restricted sections needs the PI, a reason and a single-use password re-check (purpose isf_inspection_restricted).
create or replace function isf_create_inspection(p_index_id uuid, p jsonb, p_token_hash text, p_code_hash text, p_proof uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v isf_indexes;
  s isf_inspection_sessions;
  v_starts timestamptz := greatest(coalesce((p ->> 'starts_at')::timestamptz, now()), now());
  v_ends timestamptz := (p ->> 'ends_at')::timestamptz;
  v_scope text[] := coalesce(array(select distinct jsonb_array_elements_text(coalesce(p -> 'scope_codes', '[]'))), '{}');
  v_restricted text[] := coalesce(array(select distinct jsonb_array_elements_text(coalesce(p -> 'include_restricted', '[]'))), '{}');
  v_reason text := nullif(btrim(coalesce(p ->> 'restricted_reason', '')), '');
  v_sig uuid;
  v_bad text;
begin
  select * into v from isf_indexes where id = p_index_id;
  if not found or not isf_can_access_study(v.org_id, v.study_id) then raise exception 'ISF Index not found' using errcode = 'P0002'; end if;
  if not isf_can_approve(v.org_id) then
    raise exception 'Only the PI or the ISF owner can create inspection links' using errcode = '42501';
  end if;
  if v_ends is null or v_ends <= now() then raise exception 'The link must end in the future' using errcode = '22023'; end if;
  if v_ends > v_starts + interval '90 days' then raise exception 'A link can last at most 90 days; extend it later if needed' using errcode = '22023'; end if;

  -- Scope codes must be zones or sections of this ISF's reference model.
  select c into v_bad from unnest(v_scope) c
  where not exists (select 1 from isf_rm_zones z where z.version = v.rm_version and z.code = c)
    and not exists (select 1 from isf_rm_sections x where x.version = v.rm_version and x.code = c) limit 1;
  if v_bad is not null then raise exception '% is not a zone or section of this ISF', v_bad using errcode = '22023'; end if;

  if cardinality(v_restricted) > 0 then
    if not isf_is_pi(v.org_id) then
      raise exception 'Only the PI can include restricted sections in an inspection link' using errcode = '42501';
    end if;
    select c into v_bad from unnest(v_restricted) c
    where not exists (select 1 from isf_restricted_sections r where r.index_id = v.id and r.section_code = c and r.is_active) limit 1;
    if v_bad is not null then raise exception '% is not a restricted section of this ISF', v_bad using errcode = '22023'; end if;
    if v_reason is null or length(v_reason) < 10 then
      raise exception 'Give a reason of at least 10 characters for including restricted sections' using errcode = '22023';
    end if;
    update isf_reauth_proofs set used_at = now()
    where id = p_proof and user_id = auth.uid() and purpose = 'isf_inspection_restricted' and used_at is null
      and created_at > now() - interval '5 minutes';
    if not found then
      raise exception 'Your password confirmation has expired or was already used. Enter your password again.' using errcode = '42501';
    end if;
    insert into isf_signature_events (org_id, site_id, study_id, signer_id, signer_email, meaning, reason, proof_id)
    values (v.org_id, v.site_id, v.study_id, auth.uid(), jwt_email(),
      'Released restricted sections to an inspection link: ' || array_to_string(v_restricted, ', '), v_reason, p_proof)
    returning id into v_sig;
  end if;

  insert into isf_inspection_sessions (index_id, org_id, site_id, study_id, visitor_name, visitor_email, visitor_org, visitor_type, purpose,
    starts_at, ends_at, scope_codes, include_under_review, include_versions, include_audit, include_restricted, restricted_reason,
    restricted_signature_id, download_mode, created_by, created_by_email)
  values (v.id, v.org_id, v.site_id, v.study_id, btrim(p ->> 'visitor_name'), nullif(lower(btrim(coalesce(p ->> 'visitor_email', ''))), ''),
    btrim(p ->> 'visitor_org'), p ->> 'visitor_type', btrim(p ->> 'purpose'), v_starts, v_ends, v_scope,
    coalesce((p ->> 'include_under_review')::boolean, false), coalesce((p ->> 'include_versions')::boolean, false),
    coalesce((p ->> 'include_audit')::boolean, false), v_restricted, case when v_sig is not null then v_reason end, v_sig,
    coalesce(p ->> 'download_mode', 'view_only'), auth.uid(), jwt_email())
  returning * into s;
  insert into isf_inspection_secrets (session_id, token_hash, code_hash) values (s.id, lower(p_token_hash), lower(p_code_hash));

  perform isf_inspection_audit(s, 'ISF inspection link created: ' || s.visitor_name || ' (' || s.visitor_type || ', ' || s.visitor_org || ')', null,
    concat_ws('; ',
      'until ' || to_char(s.ends_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC',
      'scope ' || coalesce(nullif(array_to_string(s.scope_codes, ', '), ''), 'whole ISF'),
      case when s.include_under_review then 'includes records under review' end,
      case when s.include_versions then 'version history' end,
      case when s.include_audit then 'audit trail' end,
      case when cardinality(s.include_restricted) > 0 then 'restricted sections ' || array_to_string(s.include_restricted, ', ') || ' (signed)' end,
      'downloads ' || replace(s.download_mode, '_', ' ')),
    s.purpose);
  return s.id;
end;
$$;
revoke all on function isf_create_inspection(uuid, jsonb, text, text, uuid) from public, anon;
grant execute on function isf_create_inspection(uuid, jsonb, text, text, uuid) to authenticated;

-- Extend (new end time) or end a link now, with a reason. Extending also unlocks a link locked by wrong codes.
create or replace function isf_change_inspection(p_session uuid, p_action text, p_ends_at timestamptz, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare
  s isf_inspection_sessions;
  v_reason text := isf_text(p_reason, 3, 'Reason');
begin
  select * into s from isf_inspection_sessions where id = p_session for update;
  if not found or not isf_can_access_study(s.org_id, s.study_id) then raise exception 'Inspection link not found' using errcode = 'P0002'; end if;
  if not isf_can_approve(s.org_id) then raise exception 'Only the PI or the ISF owner can change inspection links' using errcode = '42501'; end if;
  if s.ended_at is not null then raise exception 'This link has already been ended' using errcode = '22023'; end if;
  if p_action = 'end' then
    update isf_inspection_sessions set ended_at = now(), ended_by = auth.uid(), ended_by_email = jwt_email(), end_reason = v_reason,
      change_reason = v_reason, updated_at = now(), updated_by_email = jwt_email()
    where id = s.id;
    perform isf_inspection_audit(s, 'ISF inspection link ended: ' || s.visitor_name, 'active', 'ended', v_reason);
  elsif p_action = 'extend' then
    if p_ends_at is null or p_ends_at <= now() then raise exception 'The new end time must be in the future' using errcode = '22023'; end if;
    if p_ends_at > s.starts_at + interval '90 days' then
      raise exception 'A link can last at most 90 days from its start; create a new link for a longer review' using errcode = '22023';
    end if;
    update isf_inspection_sessions set ends_at = p_ends_at, locked_at = null, failed_attempts = 0, change_reason = v_reason,
      updated_at = now(), updated_by_email = jwt_email()
    where id = s.id;
    perform isf_inspection_audit(s, 'ISF inspection link end time changed: ' || s.visitor_name,
      to_char(s.ends_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC', to_char(p_ends_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC', v_reason);
  else
    raise exception 'Unknown action' using errcode = '22023';
  end if;
end;
$$;
revoke all on function isf_change_inspection(uuid, text, timestamptz, text) from public, anon;
grant execute on function isf_change_inspection(uuid, text, timestamptz, text) to authenticated;

-- Records that the site emailed the link (never the code) to the visitor. Called by the API after sending.
create or replace function isf_inspection_link_emailed(p_session uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s isf_inspection_sessions;
begin
  select * into s from isf_inspection_sessions where id = p_session for update;
  if not found or not isf_can_access_study(s.org_id, s.study_id) or not isf_can_approve(s.org_id) then
    raise exception 'Inspection link not found' using errcode = 'P0002';
  end if;
  update isf_inspection_sessions set link_emailed_at = now() where id = s.id;
  perform isf_inspection_audit(s, 'ISF inspection link emailed to the visitor: ' || s.visitor_name, null, s.visitor_email, 'Link only; the access code is given separately');
end;
$$;
revoke all on function isf_inspection_link_emailed(uuid) from public, anon;
grant execute on function isf_inspection_link_emailed(uuid) to authenticated;

------------------------------------------------------------------------------
-- 4. Scope (the authorisation boundary for visitors)
------------------------------------------------------------------------------
-- Is this record in the link's scope? Archived records never are. Restricted sections only when included (signed).
create or replace function isf_inspection_in_scope(s isf_inspection_sessions, d isf_documents) returns boolean
language sql stable security definer set search_path = public as $$
  select d.id is not null
    and d.org_id = s.org_id and d.site_id = s.site_id and d.study_id = s.study_id
    and d.archived_at is null and coalesce(d.status, '') <> 'Archived'
    and (
      -- Restricted section check: a record under an active restricted section needs that section included.
      not exists (
        select 1 from isf_index_items i join isf_restricted_sections r on r.index_id = s.index_id and r.section_code = i.section_code and r.is_active
        where i.id = d.index_item_id and not (i.section_code = any (s.include_restricted)))
    )
    and (
      d.id = any (s.extra_record_ids)
      or (
        (d.status = 'Approved' or (s.include_under_review and d.status = 'Under Review'))
        and (cardinality(s.scope_codes) = 0 or exists (
          select 1 from isf_index_items i where i.id = d.index_item_id and (i.zone_code = any (s.scope_codes) or i.section_code = any (s.scope_codes))))
      )
    )
$$;
revoke all on function isf_inspection_in_scope(isf_inspection_sessions, isf_documents) from public, anon, authenticated;

------------------------------------------------------------------------------
-- 5. Visitor functions (service role only; the API calls them after isf_inspection_auth)
------------------------------------------------------------------------------
-- Checks the link token and access code. Wrong codes are counted; 10 lock the link. Returns {"session": …} or
-- {"error": message safe to show the visitor}. Must not raise on a wrong code (that would roll back the count).
create or replace function isf_inspection_auth(p_token_hash text, p_code_hash text, p_login boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  sec isf_inspection_secrets;
  s isf_inspection_sessions;
begin
  select * into sec from isf_inspection_secrets where token_hash = lower(p_token_hash);
  if not found then return jsonb_build_object('error', 'This link is not valid'); end if;
  select * into s from isf_inspection_sessions where id = sec.session_id for update;
  if s.ended_at is not null then return jsonb_build_object('error', 'The site has ended this link'); end if;
  if s.locked_at is not null then return jsonb_build_object('error', 'This link is locked after too many wrong access codes. Contact the site.'); end if;
  if now() < s.starts_at then return jsonb_build_object('error', format('This link opens on %s UTC', to_char(s.starts_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI'))); end if;
  if now() >= s.ends_at then return jsonb_build_object('error', 'This link has expired. Ask the site to extend it.'); end if;
  if sec.code_hash <> lower(p_code_hash) then
    update isf_inspection_sessions set failed_attempts = failed_attempts + 1,
      locked_at = case when failed_attempts + 1 >= 10 then now() end where id = s.id;
    insert into isf_inspection_activity (session_id, org_id, site_id, study_id, kind, detail)
    values (s.id, s.org_id, s.site_id, s.study_id, case when s.failed_attempts + 1 >= 10 then 'locked' else 'failed_code' end,
      jsonb_build_object('attempt', s.failed_attempts + 1));
    if s.failed_attempts + 1 >= 10 then
      perform isf_inspection_audit(s, 'ISF inspection link locked after 10 wrong access codes: ' || s.visitor_name, 'active', 'locked', null);
    end if;
    return jsonb_build_object('error', case when s.failed_attempts + 1 >= 10
      then 'This link is locked after too many wrong access codes. Contact the site.' else 'The access code is not correct' end);
  end if;
  update isf_inspection_sessions set last_seen_at = now(), failed_attempts = 0 where id = s.id returning * into s;
  if p_login then
    insert into isf_inspection_activity (session_id, org_id, site_id, study_id, kind) values (s.id, s.org_id, s.site_id, s.study_id, 'login');
  end if;
  return jsonb_build_object('session', to_jsonb(s));
end;
$$;
revoke all on function isf_inspection_auth(text, text, boolean) from public, anon, authenticated;

-- The ISF Index placeholders in the link's zone/section scope (restricted ones included: placeholders stay visible).
create or replace function isf_inspection_index(p_session uuid) returns setof isf_index_items
language sql stable security definer set search_path = public as $$
  select i.* from isf_inspection_sessions s join isf_index_items i on i.index_id = s.index_id
  where s.id = p_session
    and (cardinality(s.scope_codes) = 0 or i.zone_code = any (s.scope_codes) or i.section_code = any (s.scope_codes))
$$;
revoke all on function isf_inspection_index(uuid) from public, anon, authenticated;

create or replace function isf_inspection_records(p_session uuid) returns setof isf_documents
language sql stable security definer set search_path = public as $$
  select d.* from isf_inspection_sessions s join isf_documents d on d.site_id = s.site_id and d.study_id = s.study_id
  where s.id = p_session and isf_inspection_in_scope(s, d)
$$;
revoke all on function isf_inspection_records(uuid) from public, anon, authenticated;

-- One record, only if in scope (null otherwise: indistinguishable from not found).
create or replace function isf_inspection_record(p_session uuid, p_record uuid) returns isf_documents
language sql stable security definer set search_path = public as $$
  select d.* from isf_inspection_sessions s join isf_documents d on d.id = p_record
  where s.id = p_session and isf_inspection_in_scope(s, d)
$$;
revoke all on function isf_inspection_record(uuid, uuid) from public, anon, authenticated;

-- Version history of an in-scope record, only when the link includes it.
create or replace function isf_inspection_versions(p_session uuid, p_record uuid) returns setof isf_document_versions
language sql stable security definer set search_path = public as $$
  select v.* from isf_inspection_sessions s join isf_document_versions v on v.document_id = p_record
  where s.id = p_session and s.include_versions and (isf_inspection_record(p_session, p_record)).id is not null
  order by v.version_no desc
$$;
revoke all on function isf_inspection_versions(uuid, uuid) from public, anon, authenticated;

-- The ISF audit trail, only when the link includes it: entries about in-scope records or about no record.
create or replace function isf_inspection_audit_trail(p_session uuid)
returns table (created_at timestamptz, actor_email text, action text, previous_value text, new_value text, signature_reason text, record_id uuid)
language sql stable security definer set search_path = public as $$
  select a.created_at, a.actor_email, a.action, a.previous_value, a.new_value, a.signature_reason, a.document_id
  from isf_inspection_sessions s join isf_audit_trail a on a.org_id = s.org_id and a.site_id = s.site_id and a.study_id = s.study_id
  where s.id = p_session and s.include_audit
    and (a.document_id is null or (isf_inspection_record(p_session, a.document_id)).id is not null)
  order by a.sequence_no desc
  limit 2000
$$;
revoke all on function isf_inspection_audit_trail(uuid) from public, anon, authenticated;

-- Logs a visitor event. Downloads also go to the ISF audit trail (ISF-D26).
create or replace function isf_inspection_log(p_session uuid, p_kind text, p_record uuid, p_detail jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare s isf_inspection_sessions;
begin
  select * into s from isf_inspection_sessions where id = p_session;
  if not found then raise exception 'Inspection link not found' using errcode = 'P0002'; end if;
  insert into isf_inspection_activity (session_id, org_id, site_id, study_id, kind, record_id, detail)
  values (s.id, s.org_id, s.site_id, s.study_id, p_kind, p_record, coalesce(p_detail, '{}'::jsonb));
  if p_kind = 'download' then
    perform isf_inspection_audit(s, 'ISF record downloaded through an inspection link', null, coalesce(p_detail ->> 'mode', s.download_mode), null, p_record);
  end if;
end;
$$;
revoke all on function isf_inspection_log(uuid, text, uuid, jsonb) from public, anon, authenticated;

-- ISF-D33: the visitor asks for a document or a clarification.
create or replace function isf_inspection_request(p_session uuid, p_kind text, p_subject text, p_detail text, p_record uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  s isf_inspection_sessions;
  v_id uuid;
begin
  select * into s from isf_inspection_sessions where id = p_session;
  if not found then raise exception 'Inspection link not found' using errcode = 'P0002'; end if;
  if p_record is not null and (isf_inspection_record(p_session, p_record)).id is null then p_record := null; end if;
  insert into isf_inspection_requests (session_id, index_id, org_id, site_id, study_id, kind, subject, detail, record_id)
  values (s.id, s.index_id, s.org_id, s.site_id, s.study_id, p_kind, btrim(p_subject), nullif(btrim(coalesce(p_detail, '')), ''), p_record)
  returning id into v_id;
  insert into isf_inspection_activity (session_id, org_id, site_id, study_id, kind, record_id, detail)
  values (s.id, s.org_id, s.site_id, s.study_id, 'request', p_record, jsonb_build_object('request_id', v_id, 'kind', p_kind, 'subject', btrim(p_subject)));
  perform isf_inspection_audit(s, 'ISF inspection request received (' || p_kind || ')', null, btrim(p_subject), null, p_record);
  return v_id;
end;
$$;
revoke all on function isf_inspection_request(uuid, text, text, text, uuid) from public, anon, authenticated;

-- The site answers a request; it may attach a record of this ISF and add it to the link's scope (restricted rules still apply).
create or replace function isf_answer_inspection_request(p_request uuid, p_response text, p_record uuid, p_extend boolean, p_close boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  r isf_inspection_requests;
  s isf_inspection_sessions;
  d isf_documents;
  v_response text := isf_text(p_response, 2, 'Response');
begin
  select * into r from isf_inspection_requests where id = p_request for update;
  if not found or not isf_can_access_study(r.org_id, r.study_id) then raise exception 'Request not found' using errcode = 'P0002'; end if;
  if not isf_can_approve(r.org_id) then raise exception 'Only the PI or the ISF owner can answer inspection requests' using errcode = '42501'; end if;
  if r.status = 'closed' then raise exception 'This request is closed' using errcode = '22023'; end if;
  select * into s from isf_inspection_sessions where id = r.session_id for update;
  if p_record is not null then
    select * into d from isf_documents where id = p_record and site_id = r.site_id and study_id = r.study_id;
    if not found or not isf_doc_id_visible(p_record) then raise exception 'That record is not in this ISF' using errcode = '22023'; end if;
    if d.archived_at is not null then raise exception 'That record is archived' using errcode = '22023'; end if;
  end if;
  update isf_inspection_requests set status = case when p_close then 'closed' else 'answered' end, response = v_response,
    response_record_id = p_record, scope_extended = (p_record is not null and coalesce(p_extend, false)),
    responded_by = auth.uid(), responded_by_email = jwt_email(), responded_at = now()
  where id = r.id;
  if p_record is not null and coalesce(p_extend, false) and not (p_record = any (s.extra_record_ids)) then
    update isf_inspection_sessions set extra_record_ids = extra_record_ids || p_record,
      change_reason = 'Record added for request: ' || r.subject, updated_at = now(), updated_by_email = jwt_email()
    where id = s.id;
  end if;
  perform isf_inspection_audit(s, 'ISF inspection request answered: ' || r.subject, r.status,
    case when p_close then 'closed' else 'answered' end || case when p_record is not null and coalesce(p_extend, false) then '; record added to the link' else '' end,
    left(v_response, 500), p_record);
end;
$$;
revoke all on function isf_answer_inspection_request(uuid, text, uuid, boolean, boolean) from public, anon;
grant execute on function isf_answer_inspection_request(uuid, text, uuid, boolean, boolean) to authenticated;

commit;
