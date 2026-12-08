-- Part 45: Participant360 sign-in and foundations (docs/part45-plan.md).
--
-- * p360_accounts links a participant to their login by ID (P45-4), not by email text.
-- * p360_invites holds single-use, 7-day invite links. Only a SHA-256 hash of the token is stored.
-- * p360_audit_trail: append-only, hash-chained per organisation (same pattern as isf_audit_trail).
-- * Writes go through security-definer functions only (Rule 10: server time; D06: no browser writes):
--     p360_prepare_invite  (site staff)        p360_invite_lookup / p360_accept_invite  (server only)
--     p360_me              (participant)       p360_submit_response                     (participant)
-- * participant_self_ids() now resolves the signed-in login through p360_accounts. Participants made before this
--   part, with no account row, still match by email until they are invited (removed in a later part).
-- * Participants can no longer insert diary answers directly: the old insert policy is dropped.
-- Participant360 tables only, plus the read-only use of participants/studies (agent-isolation rule).

-- ── Tables ────────────────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists p360_accounts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  participant_id uuid not null unique references participants(id),
  auth_user_id uuid unique,
  status text not null default 'invited' check (status in ('invited', 'active', 'disabled')),
  invited_by uuid,
  invited_at timestamptz,
  activated_at timestamptz,
  disabled_at timestamptz,
  disabled_by uuid,
  disabled_reason text,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now()
);

create table if not exists p360_invites (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  participant_id uuid not null references participants(id),
  token_hash text not null unique,
  language text not null default 'en' check (language in ('en', 'es')),
  expires_at timestamptz not null,
  used_at timestamptz,
  revoked_at timestamptz,
  sent_by uuid,
  created_at timestamptz not null default now(),
  created_by uuid
);
create index if not exists p360_invites_participant on p360_invites (participant_id);

create table if not exists p360_audit_trail (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  study_id uuid,
  site_id uuid,
  participant_id uuid,
  action text not null,
  actor_type text not null check (actor_type in ('staff', 'participant', 'system')),
  actor_id uuid,
  actor_email text,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  sequence_no bigint not null,
  prev_hash text not null,
  record_hash text not null
);
create sequence if not exists p360_audit_trail_seq;
create index if not exists p360_audit_trail_org_seq on p360_audit_trail (org_id, sequence_no);
create index if not exists p360_audit_trail_participant on p360_audit_trail (participant_id, created_at);

-- One answer per diary window.
create unique index if not exists participant_responses_one_per_activity
  on participant_responses (activity_id) where activity_id is not null;

-- ── Audit trail: chain, append-only, verifier ─────────────────────────────────────────────────────────────────────
create or replace function p360_audit_content(r p360_audit_trail) returns text
language sql stable set search_path = public as $$
  select concat_ws('|',
    r.sequence_no::text, r.prev_hash, r.org_id::text, coalesce(r.study_id::text, ''), coalesce(r.site_id::text, ''),
    coalesce(r.participant_id::text, ''), r.action, r.actor_type, coalesce(r.actor_id::text, ''),
    coalesce(r.actor_email, ''), r.detail::text, r.created_at::text)
$$;

create or replace function p360_audit_chain() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
begin
  new.created_at := now();
  if auth.uid() is not null then
    new.actor_id := auth.uid();
    new.actor_email := coalesce(jwt_email(), new.actor_email);
  end if;
  perform pg_advisory_xact_lock(hashtext('p360_audit:' || new.org_id::text));
  select record_hash into new.prev_hash from p360_audit_trail
    where org_id = new.org_id order by sequence_no desc limit 1;
  new.prev_hash := coalesce(new.prev_hash, 'GENESIS');
  new.sequence_no := nextval('p360_audit_trail_seq');
  new.record_hash := encode(digest(p360_audit_content(new), 'sha256'), 'hex');
  return new;
end;
$$;

drop trigger if exists p360_audit_chain on p360_audit_trail;
create trigger p360_audit_chain before insert on p360_audit_trail
  for each row execute function p360_audit_chain();

create or replace function p360_audit_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  -- Deletes only without a user session (service role: retention jobs, test cleanup), as isf_audit_trail.
  if tg_op = 'DELETE' and auth.uid() is null then return old; end if;
  raise exception 'p360_audit_trail is append-only: % is not allowed', tg_op;
end;
$$;

drop trigger if exists p360_audit_append_only on p360_audit_trail;
create trigger p360_audit_append_only before update or delete on p360_audit_trail
  for each row execute function p360_audit_guard();

-- Writes one audit entry. Called by the functions below and by server routes (service role); never by browsers.
create or replace function p360_log(p_participant uuid, p_action text, p_actor_type text, p_detail jsonb default '{}'::jsonb,
                                    p_actor_id uuid default null, p_actor_email text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare
  p participants;
begin
  select * into p from participants where id = p_participant;
  if p.id is null then raise exception 'p360_log: unknown participant %', p_participant; end if;
  insert into p360_audit_trail (org_id, study_id, site_id, participant_id, action, actor_type, actor_id, actor_email, detail,
                                sequence_no, prev_hash, record_hash)
  values (p.org_id, p.study_id, p.site_id, p.id, p_action, p_actor_type, p_actor_id, p_actor_email,
          coalesce(p_detail, '{}'::jsonb), 0, '', '');
end;
$$;

create or replace function verify_p360_audit_chain(p_org_id uuid)
returns table (row_sequence_no bigint, is_valid boolean)
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_prev text := 'GENESIS';
  r p360_audit_trail;
begin
  if auth.uid() is not null and not exists (
    select 1 from user_roles where user_id = auth.uid() and org_id = p_org_id and is_active
  ) then
    raise exception 'not a member of organisation %', p_org_id using errcode = '42501';
  end if;
  for r in select * from p360_audit_trail where org_id = p_org_id order by sequence_no loop
    row_sequence_no := r.sequence_no;
    is_valid := r.prev_hash = v_prev and r.record_hash = encode(digest(p360_audit_content(r), 'sha256'), 'hex');
    return next;
    v_prev := r.record_hash;
  end loop;
end;
$$;

-- ── Who may act ───────────────────────────────────────────────────────────────────────────────────────────────────
-- Site staff who can work with this participant (same rule Site360 uses for the participants table).
create or replace function p360_staff_can(p_participant uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from participants p
    where p.id = p_participant and auth.uid() is not null and site360_can_access_study(p.org_id, p.study_id)
  )
$$;

-- The participant rows the signed-in login belongs to.
create or replace function participant_self_ids()
returns setof uuid
language sql stable security definer set search_path = public as $$
  select a.participant_id from p360_accounts a
  where a.auth_user_id = auth.uid() and a.status = 'active'
  union
  -- Transition only: participants made before Part 45 have no account row and still match by email.
  select p.id from participants p
  where p.email is not null
    and lower(p.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
    and not exists (select 1 from p360_accounts a where a.participant_id = p.id)
$$;

-- ── Invites ───────────────────────────────────────────────────────────────────────────────────────────────────────
-- Site staff: records a new invite (replacing any unused one) and returns what the email needs.
create or replace function p360_prepare_invite(p_participant uuid, p_token_hash text, p_language text default 'en')
returns table (participant_code text, full_name text, email text, language text, expires_at timestamptz)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  p participants;
  a p360_accounts;
  v_lang text := case when p_language in ('en', 'es') then p_language else 'en' end;
  v_expires timestamptz := now() + interval '7 days';
begin
  if not p360_staff_can(p_participant) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  select * into p from participants where id = p_participant;
  if lower(coalesce(p.status, '')) not in ('enrolled', 'active', 'randomized') then
    raise exception 'not_enrolled' using errcode = 'P0001';
  end if;
  if coalesce(trim(p.email), '') = '' then
    raise exception 'no_email' using errcode = 'P0001';
  end if;
  if length(coalesce(p_token_hash, '')) <> 64 then
    raise exception 'bad_token' using errcode = 'P0001';
  end if;

  select * into a from p360_accounts where participant_id = p.id for update;
  if a.status = 'active' then raise exception 'already_active' using errcode = 'P0001'; end if;
  if a.status = 'disabled' then raise exception 'account_disabled' using errcode = 'P0001'; end if;

  update p360_invites set revoked_at = now()
    where p360_invites.participant_id = p.id and used_at is null and revoked_at is null;
  insert into p360_invites (org_id, participant_id, token_hash, language, expires_at, sent_by, created_by)
    values (p.org_id, p.id, p_token_hash, v_lang, v_expires, auth.uid(), auth.uid());

  if a.id is null then
    insert into p360_accounts (org_id, participant_id, status, invited_by, invited_at, created_by)
      values (p.org_id, p.id, 'invited', auth.uid(), now(), auth.uid());
  else
    update p360_accounts set invited_by = auth.uid(), invited_at = now(), updated_at = now() where id = a.id;
  end if;

  perform p360_log(p.id, 'Invite sent', 'staff', jsonb_build_object('language', v_lang, 'expires_at', v_expires));
  return query select p.participant_code, p.full_name, lower(trim(p.email)), v_lang, v_expires;
end;
$$;

-- Server only: what the activation page may show about a link.
create or replace function p360_invite_lookup(p_token_hash text)
returns table (state text, first_name text, email text, language text)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  i p360_invites;
  p participants;
begin
  select * into i from p360_invites where token_hash = p_token_hash;
  if i.id is null then return query select 'unknown'::text, null::text, null::text, 'en'::text; return; end if;
  select * into p from participants where id = i.participant_id;
  return query select
    case when i.used_at is not null then 'used'
         when i.revoked_at is not null then 'revoked'
         when i.expires_at <= now() then 'expired'
         else 'valid' end,
    split_part(coalesce(p.full_name, ''), ' ', 1), lower(trim(p.email)), i.language;
end;
$$;

-- Server only: after the server created (or found) the login, mark the invite used and the account active.
create or replace function p360_accept_invite(p_token_hash text, p_auth_user_id uuid)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  i p360_invites;
  other uuid;
begin
  select * into i from p360_invites where token_hash = p_token_hash for update;
  if i.id is null then raise exception 'unknown' using errcode = 'P0002'; end if;
  if i.used_at is not null or i.revoked_at is not null or i.expires_at <= now() then
    raise exception 'gone' using errcode = 'P0001';
  end if;
  select participant_id into other from p360_accounts where auth_user_id = p_auth_user_id and participant_id <> i.participant_id;
  if other is not null then raise exception 'login_in_use' using errcode = 'P0001'; end if;

  update p360_invites set used_at = now() where id = i.id;
  update p360_accounts set auth_user_id = p_auth_user_id, status = 'active', activated_at = now(), updated_at = now()
    where participant_id = i.participant_id;
  perform p360_log(i.participant_id, 'Account activated', 'participant', jsonb_build_object('invite_id', i.id), p_auth_user_id);
  return i.participant_id;
end;
$$;

-- ── Participant: own record ───────────────────────────────────────────────────────────────────────────────────────
create or replace function p360_me()
returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', p.id, 'participant_code', p.participant_code, 'full_name', p.full_name, 'status', p.status,
    'language', coalesce(p.language_preference, 'en'), 'enrolled_at', p.enrolled_at,
    'study', jsonb_build_object('study_id', s.study_id, 'sponsor', s.sponsor, 'protocol', s.protocol))
  from participants p
  left join studies s on s.id = p.study_id
  where p.id in (select participant_self_ids())
  order by p.enrolled_at desc nulls last
  limit 1
$$;

-- ── Participant: submit one diary answer ──────────────────────────────────────────────────────────────────────────
-- The server decides the window result and the clock check (D10, D11); the browser sends only the answers and its
-- own device time. Offline entries made inside the window are accepted up to 72 hours after it closes.
create or replace function p360_submit_response(
  p_activity uuid, p_payload jsonb, p_entered_at_device timestamptz,
  p_device_timezone text default null, p_timezone_offset integer default null, p_submitted_offline boolean default false)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  act participant_activities;
  p participants;
  it record;
  v_val jsonb;
  v_window text;
  v_clock text;
  v_offline boolean := coalesce(p_submitted_offline, false);
  v_device timestamptz := coalesce(p_entered_at_device, now());
  v_id uuid;
begin
  select a.* into act from participant_activities a
    where a.id = p_activity and a.participant_id in (select participant_self_ids())
    for update;
  if act.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into p from participants where id = act.participant_id;
  if lower(coalesce(p.status, '')) in ('withdrawn', 'completed', 'screen failed', 'lost to follow-up') then
    raise exception 'participation_ended' using errcode = 'P0001';
  end if;
  if act.status = 'completed' or exists (select 1 from participant_responses r where r.activity_id = act.id) then
    raise exception 'already_submitted' using errcode = 'P0001';
  end if;
  if act.status in ('missing', 'cancelled') then raise exception 'window_closed' using errcode = 'P0001'; end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then raise exception 'bad_payload' using errcode = 'P0001'; end if;

  -- Window (server time).
  if act.window_start is not null and now() < act.window_start then
    raise exception 'not_open' using errcode = 'P0001';
  elsif act.window_end is null or now() <= act.window_end then
    v_window := 'in_window';
  elsif v_offline and v_device <= now() and v_device >= coalesce(act.window_start, '-infinity'::timestamptz)
        and v_device <= act.window_end and now() <= act.window_end + interval '72 hours' then
    v_window := 'in_window_offline';
  else
    raise exception 'window_closed' using errcode = 'P0001';
  end if;

  -- Clock check (flag, don't refuse).
  v_clock := case
    when v_device > now() + interval '5 minutes' then 'future_device_time'
    when p.enrolled_at is not null and v_device < p.enrolled_at then 'before_enrolment'
    when not v_offline and abs(extract(epoch from now() - v_device)) > 900 then 'device_clock_skew'
    when v_offline then 'offline_consistent'
    else 'consistent' end;

  -- Answers: required items present, numbers inside their range.
  for it in select id, label_en, item_type, required, min_value, max_value from instrument_items
            where instrument_version_id = act.instrument_version_id loop
    v_val := p_payload -> it.id::text;
    if coalesce(it.required, false) and (v_val is null or v_val = 'null'::jsonb or v_val = '""'::jsonb) then
      raise exception 'missing_answer' using errcode = 'P0001', detail = it.label_en;
    end if;
    if v_val is not null and jsonb_typeof(v_val) = 'number'
       and ((it.min_value is not null and (v_val #>> '{}')::numeric < it.min_value)
         or (it.max_value is not null and (v_val #>> '{}')::numeric > it.max_value)) then
      raise exception 'out_of_range' using errcode = 'P0001', detail = it.label_en;
    end if;
  end loop;

  insert into participant_responses (participant_id, activity_id, instrument_version_id, payload, entered_at_device,
                                     device_timezone, timezone_offset, submitted_offline, clock_integrity_status,
                                     window_evaluation_result)
  values (act.participant_id, act.id, act.instrument_version_id, p_payload, v_device, p_device_timezone,
          p_timezone_offset, v_offline, v_clock, v_window)
  returning id into v_id;

  update participant_activities set status = 'completed', completed_at = now() where id = act.id;

  perform p360_log(act.participant_id, 'Diary answer received', 'participant',
    jsonb_build_object('activity_id', act.id, 'response_id', v_id, 'window', v_window, 'clock', v_clock, 'offline', v_offline));
  return jsonb_build_object('id', v_id, 'window', v_window, 'clock', v_clock);
end;
$$;

-- ── Row-level security ────────────────────────────────────────────────────────────────────────────────────────────
alter table p360_accounts enable row level security;
alter table p360_invites enable row level security;
alter table p360_audit_trail enable row level security;

drop policy if exists "participant reads own account" on p360_accounts;
create policy "participant reads own account" on p360_accounts for select using (auth_user_id = auth.uid());
drop policy if exists "site staff read accounts" on p360_accounts;
create policy "site staff read accounts" on p360_accounts for select using (p360_staff_can(participant_id));

drop policy if exists "site staff read invites" on p360_invites;
create policy "site staff read invites" on p360_invites for select using (p360_staff_can(participant_id));

drop policy if exists "site staff read p360 audit" on p360_audit_trail;
create policy "site staff read p360 audit" on p360_audit_trail for select
  using (participant_id is not null and p360_staff_can(participant_id));
-- No insert/update/delete policies: all writes go through the functions above.

-- Diary answers only through p360_submit_response (D06).
drop policy if exists "participant self insert" on participant_responses;

-- participant_preferences: the old policy read auth.users, which signed-in users cannot select, so it always failed.
drop policy if exists "participant self access" on participant_preferences;
drop policy if exists "participant self read" on participant_preferences;
create policy "participant self read" on participant_preferences for select
  using (participant_id in (select participant_self_ids()));

-- ── Grants: functions are not callable by default ─────────────────────────────────────────────────────────────────
revoke execute on function p360_log(uuid, text, text, jsonb, uuid, text) from public, anon, authenticated;
revoke execute on function p360_invite_lookup(text) from public, anon, authenticated;
revoke execute on function p360_accept_invite(text, uuid) from public, anon, authenticated;
revoke execute on function p360_prepare_invite(uuid, text, text) from public, anon;
revoke execute on function p360_me() from public, anon;
revoke execute on function p360_submit_response(uuid, jsonb, timestamptz, text, integer, boolean) from public, anon;
revoke execute on function p360_staff_can(uuid) from public, anon;
revoke execute on function verify_p360_audit_chain(uuid) from public, anon;
revoke execute on function participant_self_ids() from public, anon;

grant execute on function p360_log(uuid, text, text, jsonb, uuid, text) to service_role;
grant execute on function p360_invite_lookup(text) to service_role;
grant execute on function p360_accept_invite(text, uuid) to service_role;
grant execute on function p360_prepare_invite(uuid, text, text) to authenticated;
grant execute on function p360_me() to authenticated;
grant execute on function p360_submit_response(uuid, jsonb, timestamptz, text, integer, boolean) to authenticated;
grant execute on function p360_staff_can(uuid) to authenticated;
grant execute on function verify_p360_audit_chain(uuid) to authenticated, service_role;
grant execute on function participant_self_ids() to authenticated;
