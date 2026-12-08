-- Part 47 (docs/part47-plan.md): Participant360 study schedules and diary windows.
-- * A schedule entry (study_instrument_config) gives one published questionnaire version to every enrolled
--   participant of a study: how often, first day after enrolment, number of windows, local opening time, hours open,
--   default time zone. Draft -> active -> ended; only Investigator / PI activate or end, with a reason (audited).
-- * Windows (participant_activities) are created at enrolment by a trigger on participants, in the participant's
--   time zone; only windows that have not closed yet are created. Withdrawn / completed participants: unanswered
--   windows that have not closed are cancelled. Nothing is deleted.
-- * Open/closed is the clock (window_start / window_end). p360_close_windows() marks closed, unanswered windows
--   missing (pg_cron every 15 minutes). An offline entry made inside the window and synced within 72 hours still
--   completes a missed window.
-- Same window rules as lib/p360/schedule.ts. Participant360 tables only; the trigger on participants only calls
-- Participant360 functions and never changes the participant row.

-- ── Columns ───────────────────────────────────────────────────────────────────────────────────────────────────────
alter table study_instrument_config
  add column if not exists org_id uuid references organizations(id),
  add column if not exists status text not null default 'draft',
  add column if not exists label text,
  add column if not exists repeat_every_days integer,
  add column if not exists occurrences integer,
  add column if not exists start_day integer,
  add column if not exists open_time time,
  add column if not exists window_hours integer,
  add column if not exists default_timezone text,
  add column if not exists created_by uuid,
  add column if not exists updated_at timestamptz,
  add column if not exists activated_at timestamptz,
  add column if not exists activated_by uuid,
  add column if not exists activate_reason text,
  add column if not exists ended_at timestamptz,
  add column if not exists ended_by uuid,
  add column if not exists end_reason text,
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by_id uuid,
  add column if not exists deletion_reason text;

-- Rows made before this part (none on PROD) have no schedule details: end them.
update study_instrument_config set status = 'ended', ended_at = now(), end_reason = 'Created before study schedules (Part 47)'
where status = 'draft' and open_time is null;

alter table study_instrument_config drop constraint if exists study_instrument_config_status_check;
alter table study_instrument_config add constraint study_instrument_config_status_check
  check (status in ('draft', 'active', 'ended', 'discarded'));
alter table study_instrument_config drop constraint if exists study_instrument_config_shape_check;
alter table study_instrument_config add constraint study_instrument_config_shape_check check (
  status in ('ended', 'discarded') or (
    frequency in ('once', 'daily', 'weekly', 'every_n_days')
    and occurrences between 1 and 400 and start_day between 0 and 365 and window_hours between 1 and 48
    and open_time is not null and default_timezone is not null
    and (frequency = 'once' or (repeat_every_days between 1 and 90 and window_hours <= repeat_every_days * 24))
    and (frequency <> 'once' or occurrences = 1)));
create index if not exists study_instrument_config_study on study_instrument_config (study_id, status);

alter table participant_activities
  add column if not exists schedule_id uuid references study_instrument_config(id),
  add column if not exists occurrence integer,
  add column if not exists missing_at timestamptz,
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancel_reason text;
create unique index if not exists participant_activities_one_per_occurrence
  on participant_activities (participant_id, schedule_id, occurrence) where schedule_id is not null;
create index if not exists participant_activities_open on participant_activities (window_end)
  where status in ('scheduled', 'due');

-- ── Helpers ───────────────────────────────────────────────────────────────────────────────────────────────────────
create or replace function p360_valid_timezone(p_tz text) returns boolean
language sql stable set search_path = public as $$
  select p_tz is not null and exists (select 1 from pg_timezone_names where name = p_tz)
$$;

create or replace function p360_participant_active(p_status text) returns boolean
language sql immutable as $$ select lower(coalesce(p_status, '')) in ('enrolled', 'active', 'randomized') $$;

create or replace function p360_participant_ended(p_status text) returns boolean
language sql immutable as $$
  select lower(coalesce(p_status, '')) in ('withdrawn', 'completed', 'screen failed', 'screen fail', 'lost to follow-up', 'lost to follow up')
$$;

-- Window k (1-based) of a schedule for an anchor date, in a time zone: local date + opening time, then hours open.
create or replace function p360_window(p_anchor date, p_start_day integer, p_every integer, p_k integer,
                                       p_open time, p_hours integer, p_tz text)
returns table (window_start timestamptz, window_end timestamptz)
language sql stable set search_path = public as $$
  select s, s + make_interval(hours => p_hours)
  from (select ((p_anchor + p_start_day + (p_k - 1) * coalesce(p_every, 0)) + p_open) at time zone p_tz as s) x
$$;

-- ── Windows for one participant ───────────────────────────────────────────────────────────────────────────────────
-- Creates the windows of every active schedule of the participant's study that have not closed yet and don't exist.
-- Internal (no grant): called by the trigger, by activation and by service-role tests.
create or replace function p360_build_windows(p_participant uuid, p_schedule uuid default null) returns integer
language plpgsql security definer set search_path = public as $$
declare
  p participants;
  s study_instrument_config;
  v_pref text;
  v_tz text;
  v_anchor date;
  k integer;
  w record;
  n integer := 0;
begin
  select * into p from participants where id = p_participant;
  if p.id is null or not p360_participant_active(p.status) then return 0; end if;
  select pp.timezone into v_pref from participant_preferences pp where pp.participant_id = p.id
    order by pp.updated_at desc nulls last limit 1;
  for s in select * from study_instrument_config c
           where c.study_id = p.study_id and c.status = 'active' and (p_schedule is null or c.id = p_schedule) loop
    v_tz := case when p360_valid_timezone(v_pref) then v_pref else s.default_timezone end;
    v_anchor := (coalesce(p.enrolled_at, now()) at time zone v_tz)::date;
    for k in 1..s.occurrences loop
      select * into w from p360_window(v_anchor, s.start_day, s.repeat_every_days, k, s.open_time, s.window_hours, v_tz);
      continue when w.window_end <= now();
      insert into participant_activities (participant_id, study_id, instrument_version_id, activity_type, status,
                                          window_start, window_end, schedule_id, occurrence)
      values (p.id, p.study_id, s.instrument_version_id, 'diary', 'scheduled', w.window_start, w.window_end, s.id, k)
      on conflict (participant_id, schedule_id, occurrence) where schedule_id is not null do nothing;
      if found then n := n + 1; end if;
    end loop;
  end loop;
  if n > 0 then
    perform p360_log(p.id, 'Diary windows created', 'system', jsonb_build_object('windows', n, 'time_zone', v_tz));
  end if;
  return n;
end;
$$;

-- Cancels a participant's unanswered windows that have not closed (optionally only one schedule / only not started).
create or replace function p360_cancel_windows(p_participant uuid, p_reason text, p_schedule uuid default null,
                                               p_only_future boolean default false) returns integer
language plpgsql security definer set search_path = public as $$
declare
  n integer;
begin
  update participant_activities a set status = 'cancelled', cancelled_at = now(), cancel_reason = left(p_reason, 1000)
  where a.participant_id = p_participant and a.status in ('scheduled', 'due') and a.window_end > now()
    and (p_schedule is null or a.schedule_id = p_schedule)
    and (not p_only_future or a.window_start > now())
    and not exists (select 1 from participant_responses r where r.activity_id = a.id);
  get diagnostics n = row_count;
  if n > 0 then
    perform p360_log(p_participant, 'Diary windows cancelled', 'system', jsonb_build_object('windows', n, 'reason', p_reason));
  end if;
  return n;
end;
$$;

-- Site360 status change → build or cancel (D04). Never changes the participant row.
create or replace function p360_participant_status_changed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if p360_participant_active(new.status) then
    perform p360_build_windows(new.id);
  elsif p360_participant_ended(new.status) and (tg_op = 'INSERT' or not p360_participant_ended(old.status)) then
    perform p360_cancel_windows(new.id, 'Participant ' || lower(new.status));
  end if;
  return null;
end;
$$;

drop trigger if exists p360_participant_status_changed on participants;
create trigger p360_participant_status_changed
  after insert or update of status, enrolled_at on participants
  for each row execute function p360_participant_status_changed();

-- ── Missed windows ────────────────────────────────────────────────────────────────────────────────────────────────
-- Marks closed, unanswered windows missing (server time). p_participant null = everyone (pg_cron, service role);
-- a signed-in user may only close windows of participants they can see (self or site staff).
create or replace function p360_close_windows(p_participant uuid default null) returns integer
language plpgsql security definer set search_path = public as $$
declare
  r record;
  n integer := 0;
begin
  if auth.uid() is not null then
    if p_participant is null then raise exception 'forbidden' using errcode = '42501'; end if;
    if not (p_participant in (select participant_self_ids()) or p360_staff_can(p_participant)) then
      raise exception 'forbidden' using errcode = '42501';
    end if;
  end if;
  for r in
    update participant_activities a set status = 'missing', missing_at = now()
    where a.status in ('scheduled', 'due') and a.window_end is not null and a.window_end < now()
      and (p_participant is null or a.participant_id = p_participant)
      and not exists (select 1 from participant_responses x where x.activity_id = a.id)
    returning a.id, a.participant_id, a.window_end
  loop
    perform p360_log(r.participant_id, 'Diary window missed', 'system', jsonb_build_object('activity_id', r.id, 'window_end', r.window_end));
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- ── Schedules (staff) ─────────────────────────────────────────────────────────────────────────────────────────────
create or replace function p360_study_org(p_study uuid) returns uuid
language sql stable security definer set search_path = public as $$ select org_id from studies where id = p_study $$;

create or replace function p360_save_schedule(
  p_schedule uuid, p_study uuid, p_version uuid, p_label text, p_frequency text, p_repeat_every_days integer,
  p_occurrences integer, p_start_day integer, p_open_time time, p_window_hours integer, p_default_timezone text)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := p360_study_org(p_study);
  v_every integer := case p_frequency when 'daily' then 1 when 'weekly' then 7 when 'once' then null else p_repeat_every_days end;
  s study_instrument_config;
  v_id uuid;
begin
  if v_org is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  if not p360_library_can_edit(v_org) then raise exception 'forbidden' using errcode = '42501'; end if;
  if not exists (select 1 from instrument_versions v join instruments i on i.id = v.instrument_id
                 where v.id = p_version and v.status = 'published' and i.org_id = v_org) then
    raise exception 'version_not_published' using errcode = 'P0001';
  end if;
  if not p360_valid_timezone(p_default_timezone) then raise exception 'bad_timezone' using errcode = 'P0001'; end if;
  if p_frequency not in ('once', 'daily', 'weekly', 'every_n_days')
     or coalesce(p_occurrences, 0) not between 1 and 400 or coalesce(p_start_day, -1) not between 0 and 365
     or coalesce(p_window_hours, 0) not between 1 and 48 or p_open_time is null
     or (p_frequency = 'once' and p_occurrences <> 1)
     or (p_frequency <> 'once' and (coalesce(v_every, 0) not between 1 and 90 or p_window_hours > v_every * 24)) then
    raise exception 'bad_schedule' using errcode = 'P0001';
  end if;
  if p_schedule is null then
    insert into study_instrument_config (org_id, study_id, instrument_version_id, label, frequency, repeat_every_days,
      occurrences, start_day, open_time, window_hours, default_timezone, status, active, created_by, configured_by, updated_at)
    values (v_org, p_study, p_version, nullif(left(btrim(coalesce(p_label, '')), 200), ''), p_frequency, v_every,
      p_occurrences, p_start_day, p_open_time, p_window_hours, p_default_timezone, 'draft', false, auth.uid(), auth.uid(), now())
    returning id into v_id;
    perform p360_log_org(v_org, 'Schedule drafted', jsonb_build_object('schedule_id', v_id, 'study_id', p_study, 'version_id', p_version));
    return v_id;
  end if;
  select * into s from study_instrument_config where id = p_schedule for update;
  if s.id is null or s.study_id <> p_study then raise exception 'not_found' using errcode = 'P0002'; end if;
  if s.status <> 'draft' then raise exception 'schedule_locked' using errcode = 'P0001'; end if;
  update study_instrument_config set instrument_version_id = p_version, label = nullif(left(btrim(coalesce(p_label, '')), 200), ''),
    frequency = p_frequency, repeat_every_days = v_every, occurrences = p_occurrences, start_day = p_start_day,
    open_time = p_open_time, window_hours = p_window_hours, default_timezone = p_default_timezone, updated_at = now()
  where id = p_schedule;
  perform p360_log_org(v_org, 'Schedule draft changed', jsonb_build_object('schedule_id', p_schedule,
    'before', to_jsonb(s) - array['created_at', 'updated_at'], 'version_id', p_version));
  return p_schedule;
end;
$$;

create or replace function p360_activate_schedule(p_schedule uuid, p_reason text) returns integer
language plpgsql security definer set search_path = public as $$
declare
  s study_instrument_config;
  p record;
  n integer := 0;
begin
  select * into s from study_instrument_config where id = p_schedule for update;
  if s.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  if not p360_library_can_publish(s.org_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if s.status <> 'draft' then raise exception 'schedule_locked' using errcode = 'P0001'; end if;
  if btrim(coalesce(p_reason, '')) = '' then raise exception 'reason_required' using errcode = 'P0001'; end if;
  if not exists (select 1 from instrument_versions where id = s.instrument_version_id and status = 'published') then
    raise exception 'version_not_published' using errcode = 'P0001';
  end if;
  update study_instrument_config set status = 'active', active = true, activated_at = now(), activated_by = auth.uid(),
    activate_reason = left(btrim(p_reason), 1000), updated_at = now() where id = s.id;
  for p in select id from participants where study_id = s.study_id and p360_participant_active(status) loop
    n := n + p360_build_windows(p.id, s.id);
  end loop;
  perform p360_log_org(s.org_id, 'Schedule activated', jsonb_build_object('schedule_id', s.id, 'study_id', s.study_id,
    'version_id', s.instrument_version_id, 'reason', btrim(p_reason), 'windows_created', n));
  return n;
end;
$$;

create or replace function p360_end_schedule(p_schedule uuid, p_reason text) returns integer
language plpgsql security definer set search_path = public as $$
declare
  s study_instrument_config;
  p record;
  n integer := 0;
begin
  select * into s from study_instrument_config where id = p_schedule for update;
  if s.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  if not p360_library_can_publish(s.org_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if s.status <> 'active' then raise exception 'not_active' using errcode = 'P0001'; end if;
  if btrim(coalesce(p_reason, '')) = '' then raise exception 'reason_required' using errcode = 'P0001'; end if;
  update study_instrument_config set status = 'ended', active = false, ended_at = now(), ended_by = auth.uid(),
    end_reason = left(btrim(p_reason), 1000), updated_at = now() where id = s.id;
  -- Windows already open stay open; windows that haven't started are cancelled.
  for p in select distinct participant_id from participant_activities where schedule_id = s.id loop
    n := n + p360_cancel_windows(p.participant_id, 'Schedule ended: ' || btrim(p_reason), s.id, true);
  end loop;
  perform p360_log_org(s.org_id, 'Schedule ended', jsonb_build_object('schedule_id', s.id, 'study_id', s.study_id,
    'reason', btrim(p_reason), 'windows_cancelled', n));
  return n;
end;
$$;

create or replace function p360_discard_schedule(p_schedule uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  s study_instrument_config;
begin
  select * into s from study_instrument_config where id = p_schedule for update;
  if s.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  if not p360_library_can_edit(s.org_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if s.status <> 'draft' then raise exception 'schedule_locked' using errcode = 'P0001'; end if;
  if btrim(coalesce(p_reason, '')) = '' then raise exception 'reason_required' using errcode = 'P0001'; end if;
  update study_instrument_config set status = 'discarded', deleted_at = now(), deleted_by_id = auth.uid(),
    deletion_reason = left(btrim(p_reason), 1000), updated_at = now() where id = s.id;
  perform p360_log_org(s.org_id, 'Schedule draft discarded', jsonb_build_object('schedule_id', s.id, 'reason', btrim(p_reason)));
end;
$$;

-- Active and ended schedules can't change except through the functions above (status fields only).
create or replace function p360_schedule_guard() returns trigger
language plpgsql set search_path = public as $$
declare
  v_keep text[] := array['status', 'active', 'ended_at', 'ended_by', 'end_reason', 'updated_at'];
begin
  if tg_op = 'DELETE' then
    if auth.uid() is null then return old; end if;  -- service role cleanup only (tests)
    raise exception 'schedule_locked' using errcode = 'P0001';
  end if;
  if old.status in ('draft') then return new; end if;
  if old.status = 'active' and new.status = 'ended' and (to_jsonb(new) - v_keep) = (to_jsonb(old) - v_keep) then return new; end if;
  raise exception 'schedule_locked' using errcode = 'P0001';
end;
$$;

drop trigger if exists p360_schedule_guard on study_instrument_config;
create trigger p360_schedule_guard before update or delete on study_instrument_config
  for each row execute function p360_schedule_guard();

-- ── Participant: time zone saved at account set-up (P47-8) ────────────────────────────────────────────────────────
-- Windows are made at enrolment, usually before the participant sets up their account, so they start in the
-- schedule's default time zone. Saving the participant's own zone re-times the windows that have not started yet
-- (same day number, same local opening time); open and past windows never move.
drop function if exists p360_set_timezone(uuid, text);
create or replace function p360_set_timezone(p_participant uuid, p_tz text) returns integer
language plpgsql security definer set search_path = public as $$
declare
  p participants;
  a record;
  w record;
  n integer := 0;
begin
  if not p360_valid_timezone(p_tz) then return 0; end if;
  update participant_preferences set timezone = p_tz, updated_at = now() where participant_id = p_participant;
  if not found then
    insert into participant_preferences (participant_id, timezone, created_at, updated_at) values (p_participant, p_tz, now(), now());
  end if;
  select * into p from participants where id = p_participant;
  for a in select x.id, x.occurrence, s.start_day, s.repeat_every_days, s.open_time, s.window_hours
           from participant_activities x join study_instrument_config s on s.id = x.schedule_id
           where x.participant_id = p_participant and x.status in ('scheduled', 'due') and x.window_start > now()
             and not exists (select 1 from participant_responses r where r.activity_id = x.id) loop
    select * into w from p360_window((coalesce(p.enrolled_at, now()) at time zone p_tz)::date, a.start_day,
                                     a.repeat_every_days, a.occurrence, a.open_time, a.window_hours, p_tz);
    if w.window_start > now() then
      update participant_activities set window_start = w.window_start, window_end = w.window_end where id = a.id;
      n := n + 1;
    end if;
  end loop;
  if n > 0 then
    perform p360_log(p_participant, 'Diary windows moved to participant time zone', 'system', jsonb_build_object('windows', n, 'time_zone', p_tz));
  end if;
  return n;
end;
$$;

-- ── Participant answers: an offline entry may complete a window already marked missing (P47-6) ───────────────────
create or replace function p360_submit_response(
  p_activity uuid, p_payload jsonb, p_entered_at_device timestamptz,
  p_device_timezone text default null, p_timezone_offset integer default null, p_submitted_offline boolean default false)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  act participant_activities;
  p participants;
  v_status text;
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
  if p360_participant_ended(p.status) then raise exception 'participation_ended' using errcode = 'P0001'; end if;
  if act.status = 'completed' or exists (select 1 from participant_responses r where r.activity_id = act.id) then
    raise exception 'already_submitted' using errcode = 'P0001';
  end if;
  if act.status = 'cancelled' or (act.status in ('missing', 'missed') and not v_offline) then
    raise exception 'window_closed' using errcode = 'P0001';
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then raise exception 'bad_payload' using errcode = 'P0001'; end if;
  select status into v_status from instrument_versions where id = act.instrument_version_id;
  if v_status is null or v_status not in ('published', 'retired') then raise exception 'not_found' using errcode = 'P0002'; end if;

  -- Window (server time).
  if act.window_start is not null and now() < act.window_start then
    raise exception 'not_open' using errcode = 'P0001';
  elsif (act.window_end is null or now() <= act.window_end) and act.status not in ('missing', 'missed') then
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

  -- Answers: "only ask if", required, type, choice and range (Part 46, P46-9).
  perform p360_check_answers(act.instrument_version_id, p_payload);

  insert into participant_responses (participant_id, activity_id, instrument_version_id, payload, entered_at_device,
                                     device_timezone, timezone_offset, submitted_offline, clock_integrity_status,
                                     window_evaluation_result)
  values (act.participant_id, act.id, act.instrument_version_id, p_payload, v_device, p_device_timezone,
          p_timezone_offset, v_offline, v_clock, v_window)
  returning id into v_id;

  update participant_activities set status = 'completed', completed_at = now() where id = act.id;

  perform p360_log(act.participant_id, 'Diary answer received', 'participant',
    jsonb_build_object('activity_id', act.id, 'response_id', v_id, 'window', v_window, 'clock', v_clock, 'offline', v_offline,
                       'was_missing', act.status in ('missing', 'missed')));
  return jsonb_build_object('id', v_id, 'window', v_window, 'clock', v_clock);
end;
$$;

-- ── Row-level security ────────────────────────────────────────────────────────────────────────────────────────────
alter table study_instrument_config enable row level security;
drop policy if exists "site staff read schedules" on study_instrument_config;
create policy "site staff read schedules" on study_instrument_config for select using (p360_library_can_edit(org_id));

drop policy if exists "site staff read diary windows" on participant_activities;
create policy "site staff read diary windows" on participant_activities for select using (p360_staff_can(participant_id));

-- ── Grants ────────────────────────────────────────────────────────────────────────────────────────────────────────
revoke execute on function p360_build_windows(uuid, uuid) from public, anon, authenticated;
revoke execute on function p360_cancel_windows(uuid, text, uuid, boolean) from public, anon, authenticated;
revoke execute on function p360_set_timezone(uuid, text) from public, anon, authenticated;
revoke execute on function p360_participant_status_changed() from public, anon, authenticated;
revoke execute on function p360_close_windows(uuid) from public, anon;
revoke execute on function p360_study_org(uuid) from public, anon;
revoke execute on function p360_save_schedule(uuid, uuid, uuid, text, text, integer, integer, integer, time, integer, text) from public, anon;
revoke execute on function p360_activate_schedule(uuid, text) from public, anon;
revoke execute on function p360_end_schedule(uuid, text) from public, anon;
revoke execute on function p360_discard_schedule(uuid, text) from public, anon;

grant execute on function p360_build_windows(uuid, uuid) to service_role;
grant execute on function p360_cancel_windows(uuid, text, uuid, boolean) to service_role;
grant execute on function p360_set_timezone(uuid, text) to service_role;
grant execute on function p360_close_windows(uuid) to authenticated, service_role;
grant execute on function p360_study_org(uuid) to authenticated;
grant execute on function p360_save_schedule(uuid, uuid, uuid, text, text, integer, integer, integer, time, integer, text) to authenticated;
grant execute on function p360_activate_schedule(uuid, text) to authenticated;
grant execute on function p360_end_schedule(uuid, text) to authenticated;
grant execute on function p360_discard_schedule(uuid, text) to authenticated;

-- ── Scheduler: mark missed windows every 15 minutes ───────────────────────────────────────────────────────────────
create extension if not exists pg_cron;
select cron.unschedule(jobid) from cron.job where jobname = 'p360-close-windows';
select cron.schedule('p360-close-windows', '*/15 * * * *', $$select public.p360_close_windows()$$);
