-- Part 52 (docs/part52-plan.md): Participant360 email reminders (D17). The database decides which reminders are due
-- (every 15 minutes, pg_cron) and queues them in the outbox; /api/cron/p360-alerts sends them. Nothing is sent unless
-- an Investigator or PI switched reminders on for the study with the ethics/IRB approval reference. Never after the
-- entry is done, the window closed, the participant stopped taking part, the account is off, or the participant
-- switched reminders off: checked when queued and again just before sending. Emails carry no study or health details.

-- ── Study settings ────────────────────────────────────────────────────────────────────────────────────────────────
alter table p360_study_settings
  add column if not exists reminders_on boolean not null default false,
  add column if not exists reminders_on_at timestamptz,
  add column if not exists reminder_before_close_hours integer not null default 2,
  add column if not exists quiet_start time not null default '21:00',
  add column if not exists quiet_end time not null default '08:00',
  add column if not exists reminder_daily_limit integer not null default 3,
  add column if not exists reminder_approval_ref text,
  add column if not exists reminder_approval_date date;
alter table p360_study_settings drop constraint if exists p360_study_settings_reminders_check;
alter table p360_study_settings add constraint p360_study_settings_reminders_check check (
  reminder_before_close_hours between 0 and 24 and reminder_daily_limit between 1 and 10
  and (not reminders_on or (reminder_approval_ref is not null and reminder_approval_date is not null and reminders_on_at is not null)));

-- ── Participant choice ────────────────────────────────────────────────────────────────────────────────────────────
alter table participant_preferences add column if not exists reminders_off boolean not null default false;

-- ── Outbox: the unused participant_notifications table (0 rows on DEV and PROD) ─────────────────────────────────
alter table participant_notifications
  add column if not exists org_id uuid references organizations(id),
  add column if not exists study_id uuid references studies(id),
  add column if not exists activity_id uuid references participant_activities(id),
  add column if not exists kind text,
  add column if not exists scheduled_for timestamptz,
  add column if not exists status text not null default 'pending',
  add column if not exists attempts integer not null default 0,
  add column if not exists reason text;
alter table participant_notifications alter column channel set default 'email';
alter table participant_notifications drop constraint if exists participant_notifications_shape_check;
alter table participant_notifications add constraint participant_notifications_shape_check check (
  status in ('pending', 'sending', 'sent', 'failed', 'skipped')
  and (kind is null or kind in ('ready', 'closing')) and attempts between 0 and 5);
create unique index if not exists participant_notifications_once on participant_notifications (activity_id, kind) where activity_id is not null;
create index if not exists participant_notifications_pending on participant_notifications (scheduled_for) where status in ('pending', 'sending');
create index if not exists participant_notifications_participant on participant_notifications (participant_id, created_at desc);

alter table participant_notifications enable row level security;
drop policy if exists "participant reads own" on participant_notifications;
create policy "participant reads own" on participant_notifications for select using (participant_id in (select participant_self_ids()));
drop policy if exists "study staff read" on participant_notifications;
create policy "study staff read" on participant_notifications for select using (site360_can_access_study(org_id, study_id));
revoke insert, update, delete on participant_notifications from anon, authenticated;

-- ── Helpers (internal) ────────────────────────────────────────────────────────────────────────────────────────────
-- The participant's time zone for a window: their own if valid, else the schedule's, else UTC.
create or replace function p360_window_tz(p_activity uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select pp.timezone from participant_activities a join participant_preferences pp on pp.participant_id = a.participant_id
      where a.id = p_activity and p360_valid_timezone(pp.timezone) limit 1),
    (select c.default_timezone from participant_activities a join study_instrument_config c on c.id = a.schedule_id
      where a.id = p_activity and p360_valid_timezone(c.default_timezone)),
    'UTC')
$$;

-- When a reminder due at p_at may be sent: p_at, or the end of quiet hours (participant's local time) if p_at falls in them.
create or replace function p360_outside_quiet(p_at timestamptz, p_tz text, p_start time, p_end time) returns timestamptz
language plpgsql stable set search_path = public as $$
declare
  v_local timestamp := p_at at time zone p_tz;
  v_t time := v_local::time;
  v_next timestamp;
begin
  if p_start = p_end then return p_at; end if;
  if (p_start < p_end and v_t >= p_start and v_t < p_end) or (p_start > p_end and (v_t >= p_start or v_t < p_end)) then
    v_next := v_local::date + p_end;
    if v_next <= v_local then v_next := v_next + interval '1 day'; end if;
    return v_next at time zone p_tz;
  end if;
  return p_at;
end;
$$;

-- Why a reminder for this window must not be sent now (null = may be sent).
create or replace function p360_reminder_block(p_activity uuid) returns text
language sql stable security definer set search_path = public as $$
  select case
    when a.id is null then 'entry not found'
    when not coalesce(s.reminders_on, false) then 'reminders off for the study'
    when not p360_participant_active(p.status) then 'participant not taking part'
    when not exists (select 1 from p360_accounts c where c.participant_id = p.id and c.status = 'active') then 'no active portal account'
    when coalesce((select pp.reminders_off from participant_preferences pp where pp.participant_id = p.id), false) then 'switched off by the participant'
    when a.status not in ('scheduled', 'due') or exists (select 1 from participant_responses r where r.activity_id = a.id) then 'entry done or closed'
    when now() >= a.window_end then 'window closed'
    else null end
  from (select p_activity as id) x
  left join participant_activities a on a.id = x.id
  left join participants p on p.id = a.participant_id
  left join p360_study_settings s on s.study_id = a.study_id
$$;

-- ── Queue due reminders (pg_cron every 15 minutes) ───────────────────────────────────────────────────────────────
create or replace function p360_queue_reminders() returns integer
language plpgsql security definer set search_path = public as $$
declare
  r record;
  v_tz text;
  v_at timestamptz;
  v_block text;
  n integer := 0;
begin
  for r in
    -- "ready": windows that opened after reminders were switched on (and in the last 2 hours).
    select a.id as activity_id, a.participant_id, a.study_id, p.org_id, 'ready'::text as kind, a.window_start as due_at, a.window_end, s.quiet_start, s.quiet_end
    from participant_activities a join participants p on p.id = a.participant_id join p360_study_settings s on s.study_id = a.study_id
    where s.reminders_on and a.status in ('scheduled', 'due') and a.window_start <= now() and a.window_end > now()
      and a.window_start >= greatest(s.reminders_on_at, now() - interval '2 hours')
    union all
    -- "closing": N hours before the window closes, still not done, and later than the opening.
    select a.id, a.participant_id, a.study_id, p.org_id, 'closing', a.window_end - make_interval(hours => s.reminder_before_close_hours), a.window_end, s.quiet_start, s.quiet_end
    from participant_activities a join participants p on p.id = a.participant_id join p360_study_settings s on s.study_id = a.study_id
    where s.reminders_on and s.reminder_before_close_hours > 0 and a.status in ('scheduled', 'due')
      and a.window_end - make_interval(hours => s.reminder_before_close_hours) <= now() and a.window_end > now()
      and a.window_end - make_interval(hours => s.reminder_before_close_hours) > a.window_start
      and not exists (select 1 from participant_responses x where x.activity_id = a.id)
  loop
    continue when exists (select 1 from participant_notifications q where q.activity_id = r.activity_id and q.kind = r.kind);
    v_block := p360_reminder_block(r.activity_id);
    continue when v_block in ('entry done or closed', 'window closed', 'entry not found');
    v_tz := p360_window_tz(r.activity_id);
    v_at := p360_outside_quiet(greatest(r.due_at, now()), v_tz, r.quiet_start, r.quiet_end);
    if v_block is null and v_at >= r.window_end then v_block := 'quiet hours'; end if;
    insert into participant_notifications (org_id, study_id, participant_id, activity_id, kind, channel, trigger_type, scheduled_for, status, reason)
    values (r.org_id, r.study_id, r.participant_id, r.activity_id, r.kind, 'email', 'reminder', v_at,
            case when v_block is null then 'pending' else 'skipped' end, v_block)
    on conflict (activity_id, kind) where activity_id is not null do nothing;
    if found then n := n + 1; end if;
  end loop;
  return n;
end;
$$;

-- ── Sender (server only: /api/cron/p360-alerts, service role) ────────────────────────────────────────────────────
-- Claims due reminders, re-checking every rule; returns only what may be sent now.
create or replace function p360_claim_reminders(p_limit integer default 100)
returns table (id uuid, kind text, recipient_email text, lang text, window_end timestamptz, time_zone text)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  q participant_notifications;
  v_block text;
  v_limit integer;
begin
  for q in
    select * from participant_notifications n
    where (n.status = 'pending' or (n.status = 'sending' and n.scheduled_for < now() - interval '10 minutes'))
      and n.activity_id is not null and n.scheduled_for <= now() and n.attempts < 5
    order by n.scheduled_for limit greatest(1, least(coalesce(p_limit, 100), 500))
    for update skip locked
  loop
    v_block := p360_reminder_block(q.activity_id);
    if v_block is null and q.kind = 'ready' and now() > q.scheduled_for + interval '3 hours' then v_block := 'too late'; end if;
    if v_block is null then
      select s.reminder_daily_limit into v_limit from p360_study_settings s where s.study_id = q.study_id;
      if (select count(*) from participant_notifications x where x.participant_id = q.participant_id and x.status = 'sent'
          and x.sent_at > now() - interval '24 hours') >= coalesce(v_limit, 3) then v_block := 'daily limit'; end if;
    end if;
    if v_block is not null then
      update participant_notifications set status = 'skipped', reason = v_block where participant_notifications.id = q.id;
      continue;
    end if;
    update participant_notifications set status = 'sending', attempts = participant_notifications.attempts + 1 where participant_notifications.id = q.id;
    return query
      select q.id, q.kind, u.email::text, coalesce(nullif(p.language_preference, ''), 'en'), a.window_end, p360_window_tz(q.activity_id)
      from participants p
      join p360_accounts c on c.participant_id = p.id and c.status = 'active'
      join auth.users u on u.id = c.auth_user_id
      join participant_activities a on a.id = q.activity_id
      where p.id = q.participant_id limit 1;
  end loop;
end;
$$;

create or replace function p360_mark_reminder(p_id uuid, p_sent boolean, p_error text) returns void
language sql security definer set search_path = public as $$
  update participant_notifications set
    status = case when p_sent then 'sent' when attempts >= 5 then 'failed' else 'pending' end,
    sent_at = case when p_sent then now() else sent_at end,
    reason = case when p_sent then null else left(coalesce(p_error, 'Email could not be sent'), 500) end
  where id = p_id
$$;

-- ── Settings (Investigator or PI) ─────────────────────────────────────────────────────────────────────────────────
create or replace function p360_save_reminder_settings(p_study uuid, p_on boolean, p_before_hours integer, p_quiet_start time,
  p_quiet_end time, p_daily_limit integer, p_approval_ref text, p_approval_date date) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := p360_study_org(p_study);
  v_ref text := nullif(trim(coalesce(p_approval_ref, '')), '');
  v_was boolean;
begin
  if v_org is null or auth.uid() is null or not site360_can_access_study(v_org, p_study) then raise exception 'not_found' using errcode = 'P0002'; end if;
  if not p360_library_can_publish(v_org) then raise exception 'forbidden_reminder_settings' using errcode = 'P0001'; end if;
  if p_on is null or p_quiet_start is null or p_quiet_end is null or coalesce(p_before_hours, -1) not between 0 and 24
     or coalesce(p_daily_limit, 0) not between 1 and 10 or (v_ref is not null and length(v_ref) > 200) then
    raise exception 'bad_reminder_settings' using errcode = 'P0001';
  end if;
  if p_on and (v_ref is null or length(v_ref) < 3 or p_approval_date is null or p_approval_date > current_date) then
    raise exception 'reminder_approval_required' using errcode = 'P0001';
  end if;
  select reminders_on into v_was from p360_study_settings where study_id = p_study;
  insert into p360_study_settings (study_id, org_id, reminders_on, reminders_on_at, reminder_before_close_hours, quiet_start, quiet_end,
                                   reminder_daily_limit, reminder_approval_ref, reminder_approval_date, updated_at, updated_by)
  values (p_study, v_org, p_on, case when p_on then now() end, p_before_hours, p_quiet_start, p_quiet_end, p_daily_limit, v_ref,
          p_approval_date, now(), auth.uid())
  on conflict (study_id) do update set
    reminders_on = excluded.reminders_on,
    reminders_on_at = case when excluded.reminders_on and not p360_study_settings.reminders_on then now()
                           when excluded.reminders_on then p360_study_settings.reminders_on_at end,
    reminder_before_close_hours = excluded.reminder_before_close_hours, quiet_start = excluded.quiet_start, quiet_end = excluded.quiet_end,
    reminder_daily_limit = excluded.reminder_daily_limit, reminder_approval_ref = excluded.reminder_approval_ref,
    reminder_approval_date = excluded.reminder_approval_date, updated_at = now(), updated_by = auth.uid();
  perform p360_log_org(v_org, case when p_on and not coalesce(v_was, false) then 'Reminders switched on'
                                   when not p_on and coalesce(v_was, false) then 'Reminders switched off'
                                   else 'Reminder settings changed' end,
    jsonb_build_object('study_id', p_study, 'on', p_on, 'before_close_hours', p_before_hours, 'quiet_start', p_quiet_start,
                       'quiet_end', p_quiet_end, 'daily_limit', p_daily_limit, 'approval_ref', v_ref, 'approval_date', p_approval_date));
end;
$$;

create or replace function p360_reminder_settings(p_study uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_org uuid := p360_study_org(p_study);
  s p360_study_settings;
begin
  if v_org is null or auth.uid() is null or not site360_can_access_study(v_org, p_study) then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into s from p360_study_settings where study_id = p_study;
  return jsonb_build_object('on', coalesce(s.reminders_on, false), 'on_since', s.reminders_on_at,
    'before_close_hours', coalesce(s.reminder_before_close_hours, 2), 'quiet_start', to_char(coalesce(s.quiet_start, '21:00'::time), 'HH24:MI'),
    'quiet_end', to_char(coalesce(s.quiet_end, '08:00'::time), 'HH24:MI'), 'daily_limit', coalesce(s.reminder_daily_limit, 3),
    'approval_ref', s.reminder_approval_ref, 'approval_date', s.reminder_approval_date, 'can_edit', p360_library_can_publish(v_org));
end;
$$;

-- ── Staff reads: per participant and per window ──────────────────────────────────────────────────────────────────
create or replace function p360_reminder_status(p_study uuid)
returns table (participant_id uuid, last_sent_at timestamptz, failing boolean, switched_off boolean)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_org uuid := p360_study_org(p_study);
begin
  if v_org is null or auth.uid() is null or not site360_can_access_study(v_org, p_study) then raise exception 'not_found' using errcode = 'P0002'; end if;
  return query
  select p.id,
    (select max(n.sent_at) from participant_notifications n where n.participant_id = p.id and n.status = 'sent'),
    coalesce((select bool_and(n.status = 'failed') and count(*) = 2 from (
       select n.status from participant_notifications n where n.participant_id = p.id and n.status in ('sent', 'failed')
       order by coalesce(n.sent_at, n.scheduled_for) desc limit 2) n), false),
    coalesce((select pp.reminders_off from participant_preferences pp where pp.participant_id = p.id), false)
  from participants p where p.study_id = p_study;
end;
$$;

create or replace function p360_window_reminders(p_participant uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not p360_staff_can(p_participant) then raise exception 'not_found' using errcode = 'P0002'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('activity_id', n.activity_id, 'kind', n.kind, 'status', n.status, 'reason', n.reason,
                     'scheduled_for', n.scheduled_for, 'sent_at', n.sent_at) order by n.scheduled_for)
                   from participant_notifications n where n.participant_id = p_participant and n.activity_id is not null), '[]'::jsonb);
end;
$$;

-- ── Participant: own messages and choice ─────────────────────────────────────────────────────────────────────────
create or replace function p360_my_reminders() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'reminders_off', coalesce((select bool_or(pp.reminders_off) from participant_preferences pp where pp.participant_id in (select participant_self_ids())), false),
    'study_on', coalesce((select bool_or(s.reminders_on) from participants p join p360_study_settings s on s.study_id = p.study_id
                          where p.id in (select participant_self_ids())), false),
    'messages', coalesce((select jsonb_agg(jsonb_build_object('kind', n.kind, 'sent_at', n.sent_at, 'window_end', n.window_end) order by n.sent_at desc)
                          from (select n.kind, n.sent_at, a.window_end from participant_notifications n
                                join participant_activities a on a.id = n.activity_id
                                where n.participant_id in (select participant_self_ids()) and n.status = 'sent'
                                order by n.sent_at desc limit 50) n), '[]'::jsonb))
$$;

create or replace function p360_set_my_reminders(p_off boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_pid uuid;
  n integer := 0;
begin
  if auth.uid() is null or p_off is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  for v_pid in select participant_self_ids() loop
    update participant_preferences set reminders_off = p_off, updated_at = now() where participant_id = v_pid;
    if not found then
      insert into participant_preferences (participant_id, reminders_off, created_at, updated_at) values (v_pid, p_off, now(), now());
    end if;
    perform p360_log(v_pid, case when p_off then 'Reminders switched off by participant' else 'Reminders switched on by participant' end,
                     'participant', '{}'::jsonb, auth.uid(), jwt_email());
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'not_found' using errcode = 'P0002'; end if;
end;
$$;

-- ── Grants and schedule ───────────────────────────────────────────────────────────────────────────────────────────
do $$
declare f text;
begin
  foreach f in array array['p360_window_tz(uuid)', 'p360_outside_quiet(timestamptz, text, time, time)', 'p360_reminder_block(uuid)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['p360_queue_reminders()', 'p360_claim_reminders(integer)', 'p360_mark_reminder(uuid, boolean, text)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
  foreach f in array array['p360_save_reminder_settings(uuid, boolean, integer, time, time, integer, text, date)', 'p360_reminder_settings(uuid)',
                           'p360_reminder_status(uuid)', 'p360_window_reminders(uuid)', 'p360_my_reminders()', 'p360_set_my_reminders(boolean)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

select cron.unschedule('p360-queue-reminders') where exists (select 1 from cron.job where jobname = 'p360-queue-reminders');
select cron.schedule('p360-queue-reminders', '*/15 * * * *', $$select public.p360_queue_reminders()$$);
