-- Part 58 (docs/part55-60-plan.md, D33): personal reminder timing, with a before/after check.
-- * Study setting (Investigator/PI, audited; needs reminders on): off by default.
-- * When on, a participant's "ready" reminder is sent at their usual completion time (median local time of the
--   entries they completed in the last 14 days) once they have been in the study 14 days with at least 5 completed
--   entries, if that time is inside the window, at least 1 hour before it closes and outside quiet hours. Otherwise
--   at window start as before. "Stop once done": the send-time check (p360_reminder_block) already skips a reminder
--   whose entry is done. Each reminder records whether personal timing was used.
-- * p360_personal_timing_check(study): on-time completion in the 14 days before switching on vs since, with a verdict.
begin;

alter table p360_study_settings add column if not exists personal_timing_on boolean not null default false;
alter table p360_study_settings add column if not exists personal_timing_on_at timestamptz;
alter table participant_notifications add column if not exists personal_timing boolean not null default false;

-- The participant's usual completion time of day (their local time), or null when there isn't enough history.
create or replace function p360_usual_time(p_participant uuid, p_tz text) returns time
language sql stable security definer set search_path = public as $$
  with hist as (
    select extract(epoch from (a.completed_at at time zone p_tz)::time)::numeric as secs
    from participant_activities a
    where a.participant_id = p_participant and a.status = 'completed' and a.completed_at >= now() - interval '14 days'
  )
  select case
    when (select min(a.window_start) from participant_activities a where a.participant_id = p_participant) > now() - interval '14 days' then null
    when (select count(*) from hist) < 5 then null
    else make_interval(secs => (select percentile_cont(0.5) within group (order by secs) from hist)::double precision)::time end
$$;

-- When the "ready" reminder of this window should go out under personal timing, or null to keep window start.
create or replace function p360_personal_ready_at(p_activity uuid) returns timestamptz
language plpgsql stable security definer set search_path = public as $$
declare
  a participant_activities;
  s p360_study_settings;
  v_tz text;
  v_usual time;
  v_local timestamp;
  v_at timestamptz;
begin
  select * into a from participant_activities where id = p_activity;
  select * into s from p360_study_settings where study_id = a.study_id;
  if a.id is null or not coalesce(s.personal_timing_on, false) then return null; end if;
  v_tz := p360_window_tz(p_activity);
  v_usual := p360_usual_time(a.participant_id, v_tz);
  if v_usual is null then return null; end if;
  v_local := (a.window_start at time zone v_tz)::date + v_usual;
  v_at := v_local at time zone v_tz;
  if v_at < a.window_start then v_at := ((v_local + interval '1 day') at time zone v_tz); end if;
  -- Inside the window, before the "closing soon" reminder and at least 1 hour before it closes.
  if v_at <= a.window_start or v_at >= a.window_end - make_interval(hours => greatest(1, s.reminder_before_close_hours)) then return null; end if;
  if p360_outside_quiet(v_at, v_tz, s.quiet_start, s.quiet_end) <> v_at then return null; end if;
  return v_at;
end;
$$;

-- Same as Part 52, plus personal timing for "ready" reminders.
create or replace function p360_queue_reminders() returns integer
language plpgsql security definer set search_path = public as $$
declare
  r record;
  v_tz text;
  v_at timestamptz;
  v_personal timestamptz;
  v_block text;
  n integer := 0;
begin
  for r in
    select a.id as activity_id, a.participant_id, a.study_id, p.org_id, 'ready'::text as kind, a.window_start as due_at, a.window_end, s.quiet_start, s.quiet_end
    from participant_activities a join participants p on p.id = a.participant_id join p360_study_settings s on s.study_id = a.study_id
    where s.reminders_on and a.status in ('scheduled', 'due') and a.window_start <= now() and a.window_end > now()
      and a.window_start >= greatest(s.reminders_on_at, now() - interval '2 hours')
    union all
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
    v_personal := case when r.kind = 'ready' then p360_personal_ready_at(r.activity_id) end;
    v_at := coalesce(v_personal, p360_outside_quiet(greatest(r.due_at, now()), v_tz, r.quiet_start, r.quiet_end));
    if v_block is null and v_at >= r.window_end then v_block := 'quiet hours'; end if;
    insert into participant_notifications (org_id, study_id, participant_id, activity_id, kind, channel, trigger_type, scheduled_for, status, reason, personal_timing)
    values (r.org_id, r.study_id, r.participant_id, r.activity_id, r.kind, 'email', 'reminder', v_at,
            case when v_block is null then 'pending' else 'skipped' end, v_block, v_personal is not null)
    on conflict (activity_id, kind) where activity_id is not null do nothing;
    if found then n := n + 1; end if;
  end loop;
  return n;
end;
$$;

-- ── Setting (Investigator or PI) ──────────────────────────────────────────────────────────────────────────────────
create or replace function p360_set_personal_timing(p_study uuid, p_on boolean, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := p360_study_org(p_study);
  s p360_study_settings;
begin
  if v_org is null or auth.uid() is null or not site360_can_access_study(v_org, p_study) then raise exception 'not_found' using errcode = 'P0002'; end if;
  if not p360_library_can_publish(v_org) then raise exception 'forbidden_reminder_settings' using errcode = 'P0001'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required' using errcode = 'P0001'; end if;
  select * into s from p360_study_settings where study_id = p_study;
  if p_on and not coalesce(s.reminders_on, false) then raise exception 'reminders_not_on' using errcode = 'P0001'; end if;
  update p360_study_settings set personal_timing_on = p_on,
    personal_timing_on_at = case when p_on and not personal_timing_on then now() when p_on then personal_timing_on_at else personal_timing_on_at end,
    updated_at = now(), updated_by = auth.uid()
  where study_id = p_study;
  perform p360_log_org(v_org, case when p_on then 'Personal reminder timing switched on' else 'Personal reminder timing switched off' end,
    jsonb_build_object('study_id', p_study, 'from', coalesce(s.personal_timing_on, false), 'to', p_on, 'reason', trim(p_reason)));
end;
$$;

-- On-time completion (a window counts once closed: completed or missed) before vs since personal timing started.
create or replace function p360_personal_timing_check(p_study uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_org uuid := p360_study_org(p_study);
  s p360_study_settings;
  v_since timestamptz;
  b_done integer; b_all integer; a_done integer; a_all integer; v_sent integer;
  b_rate numeric; a_rate numeric; v_verdict text;
begin
  if v_org is null or auth.uid() is null or not site360_can_access_study(v_org, p_study) then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into s from p360_study_settings where study_id = p_study;
  v_since := s.personal_timing_on_at;
  if v_since is null then
    return jsonb_build_object('on', false, 'started_at', null, 'can_edit', p360_library_can_publish(v_org), 'reminders_on', coalesce(s.reminders_on, false));
  end if;
  select count(*) filter (where a.status = 'completed'), count(*) into b_done, b_all
  from participant_activities a where a.study_id = p_study and a.status in ('completed', 'missing')
    and a.window_end >= v_since - interval '14 days' and a.window_end < v_since;
  select count(*) filter (where a.status = 'completed'), count(*) into a_done, a_all
  from participant_activities a where a.study_id = p_study and a.status in ('completed', 'missing')
    and a.window_end >= v_since and a.window_end < now();
  select count(*) into v_sent from participant_notifications n where n.study_id = p_study and n.personal_timing and n.status = 'sent';
  b_rate := case when b_all > 0 then round(100.0 * b_done / b_all, 1) end;
  a_rate := case when a_all > 0 then round(100.0 * a_done / a_all, 1) end;
  v_verdict := case when b_all < 10 or a_all < 10 then 'not_enough_data'
                    when a_rate - b_rate >= 5 then 'better'
                    when b_rate - a_rate >= 5 then 'worse'
                    else 'no_change' end;
  return jsonb_build_object('on', s.personal_timing_on, 'started_at', v_since, 'can_edit', p360_library_can_publish(v_org),
    'reminders_on', coalesce(s.reminders_on, false),
    'before', jsonb_build_object('completed', b_done, 'closed', b_all, 'rate', b_rate),
    'after', jsonb_build_object('completed', a_done, 'closed', a_all, 'rate', a_rate),
    'personal_reminders_sent', v_sent, 'verdict', v_verdict);
end;
$$;

revoke execute on function p360_usual_time(uuid, text) from public, anon, authenticated;
revoke execute on function p360_personal_ready_at(uuid) from public, anon, authenticated;
revoke execute on function p360_set_personal_timing(uuid, boolean, text) from public, anon;
revoke execute on function p360_personal_timing_check(uuid) from public, anon;
grant execute on function p360_set_personal_timing(uuid, boolean, text) to authenticated;
grant execute on function p360_personal_timing_check(uuid) to authenticated;

commit;
