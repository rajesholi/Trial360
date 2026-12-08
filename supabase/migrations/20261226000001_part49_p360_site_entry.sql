-- Part 49 (docs/part49-plan.md): entries made by the site on a participant's behalf (D22) and suggested protocol
-- deviations from missed entries (D31). Participant360 owns the answer path; Site360 owns protocol_deviations and the
-- three site360_* functions that write it. Nothing is deleted.

-- ── Columns ───────────────────────────────────────────────────────────────────────────────────────────────────────
alter table participant_responses add column if not exists entry_source text not null default 'participant';
alter table participant_responses add column if not exists entered_by uuid;
alter table participant_responses add column if not exists entered_by_email text;
alter table participant_responses add column if not exists site_source text;
alter table participant_responses add column if not exists site_note text;
alter table participant_responses drop constraint if exists participant_responses_entry_source_check;
alter table participant_responses add constraint participant_responses_entry_source_check check (
  entry_source in ('participant', 'site')
  and (entry_source = 'participant' or (entered_by is not null and site_source in ('paper', 'phone', 'visit', 'no_device', 'other'))));

alter table study_instrument_config add column if not exists missed_is_deviation boolean not null default false;

alter table protocol_deviations add column if not exists source_activity_id uuid references participant_activities(id);
alter table protocol_deviations add column if not exists reviewed_by uuid;
alter table protocol_deviations add column if not exists reviewed_by_email text;
alter table protocol_deviations add column if not exists reviewed_at timestamptz;
alter table protocol_deviations add column if not exists review_reason text;
create unique index if not exists protocol_deviations_one_per_window on protocol_deviations (source_activity_id)
  where source_activity_id is not null;

-- ── Schedules: the deviation setting is saved with the draft (Part 47 rules otherwise unchanged) ─────────────────
drop function if exists p360_save_schedule(uuid, uuid, uuid, text, text, integer, integer, integer, time, integer, text);
create or replace function p360_save_schedule(
  p_schedule uuid, p_study uuid, p_version uuid, p_label text, p_frequency text, p_repeat_every_days integer,
  p_occurrences integer, p_start_day integer, p_open_time time, p_window_hours integer, p_default_timezone text,
  p_missed_is_deviation boolean default false)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := p360_study_org(p_study);
  v_every integer := case p_frequency when 'daily' then 1 when 'weekly' then 7 when 'once' then null else p_repeat_every_days end;
  v_dev boolean := coalesce(p_missed_is_deviation, false);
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
      occurrences, start_day, open_time, window_hours, default_timezone, missed_is_deviation, status, active, created_by,
      configured_by, updated_at)
    values (v_org, p_study, p_version, nullif(left(btrim(coalesce(p_label, '')), 200), ''), p_frequency, v_every,
      p_occurrences, p_start_day, p_open_time, p_window_hours, p_default_timezone, v_dev, 'draft', false, auth.uid(),
      auth.uid(), now())
    returning id into v_id;
    perform p360_log_org(v_org, 'Schedule drafted', jsonb_build_object('schedule_id', v_id, 'study_id', p_study,
      'version_id', p_version, 'missed_is_deviation', v_dev));
    return v_id;
  end if;
  select * into s from study_instrument_config where id = p_schedule for update;
  if s.id is null or s.study_id <> p_study then raise exception 'not_found' using errcode = 'P0002'; end if;
  if s.status <> 'draft' then raise exception 'schedule_locked' using errcode = 'P0001'; end if;
  update study_instrument_config set instrument_version_id = p_version, label = nullif(left(btrim(coalesce(p_label, '')), 200), ''),
    frequency = p_frequency, repeat_every_days = v_every, occurrences = p_occurrences, start_day = p_start_day,
    open_time = p_open_time, window_hours = p_window_hours, default_timezone = p_default_timezone,
    missed_is_deviation = v_dev, updated_at = now()
  where id = p_schedule;
  perform p360_log_org(v_org, 'Schedule draft changed', jsonb_build_object('schedule_id', p_schedule,
    'before', to_jsonb(s) - array['created_at', 'updated_at'], 'version_id', p_version));
  return p_schedule;
end;
$$;

-- ── Site entry on the participant's behalf (D22) ──────────────────────────────────────────────────────────────────
create or replace function p360_site_submit_response(p_activity uuid, p_payload jsonb, p_answered_at timestamptz,
                                                     p_source text, p_note text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  act participant_activities;
  p participants;
  v_status text;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_id uuid;
begin
  select a.* into act from participant_activities a where a.id = p_activity for update;
  if act.id is null or auth.uid() is null or not p360_staff_can(act.participant_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  select * into p from participants where id = act.participant_id;
  if not p360_library_can_edit(p.org_id) then raise exception 'forbidden_site_entry' using errcode = 'P0001'; end if;
  if not p360_participant_taking_part(p.status) then raise exception 'participation_ended' using errcode = 'P0001'; end if;
  if act.status = 'completed' or exists (select 1 from participant_responses r where r.activity_id = act.id) then
    raise exception 'already_submitted' using errcode = 'P0001';
  end if;
  if act.status = 'cancelled' then raise exception 'window_closed' using errcode = 'P0001'; end if;
  if act.window_start is null or now() < act.window_start then raise exception 'not_open' using errcode = 'P0001'; end if;
  if p_source is null or p_source not in ('paper', 'phone', 'visit', 'no_device', 'other') then
    raise exception 'bad_site_entry' using errcode = 'P0001';
  end if;
  if p_source = 'other' and (v_note is null or length(v_note) < 3) then raise exception 'note_required' using errcode = 'P0001'; end if;
  if v_note is not null and length(v_note) > 2000 then raise exception 'bad_site_entry' using errcode = 'P0001'; end if;
  if p_answered_at is null or p_answered_at < act.window_start or p_answered_at > least(act.window_end, now()) then
    raise exception 'answered_outside_window' using errcode = 'P0001';
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then raise exception 'bad_payload' using errcode = 'P0001'; end if;
  select status into v_status from instrument_versions where id = act.instrument_version_id;
  if v_status is null or v_status not in ('published', 'retired') then raise exception 'not_found' using errcode = 'P0002'; end if;
  perform p360_check_answers(act.instrument_version_id, p_payload);

  insert into participant_responses (participant_id, activity_id, instrument_version_id, payload, entered_at_device,
                                     submitted_offline, clock_integrity_status, window_evaluation_result,
                                     entry_source, entered_by, entered_by_email, site_source, site_note)
  values (act.participant_id, act.id, act.instrument_version_id, p_payload, p_answered_at, false, 'site_entered',
          'site_entered', 'site', auth.uid(), jwt_email(), p_source, v_note)
  returning id into v_id;

  update participant_activities set status = 'completed', completed_at = now() where id = act.id;

  perform p360_log(act.participant_id, 'Diary answer entered by site', 'staff',
    jsonb_build_object('activity_id', act.id, 'response_id', v_id, 'source', p_source, 'note', v_note,
                       'answered_at', p_answered_at, 'was_missing', act.status in ('missing', 'missed')));
  return jsonb_build_object('id', v_id);
end;
$$;

-- ── Site360: suggested deviations (owned by Site360; called by the trigger below) ────────────────────────────────
create or replace function site360_suggest_deviation(p_activity uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  a participant_activities;
  p participants;
  v_name text;
  v_id uuid;
begin
  select * into a from participant_activities where id = p_activity;
  if a.id is null then return null; end if;
  select * into p from participants where id = a.participant_id;
  select coalesce(c.label, i.name, 'Questionnaire') into v_name
    from study_instrument_config c
    left join instrument_versions v on v.id = c.instrument_version_id
    left join instruments i on i.id = v.instrument_id
    where c.id = a.schedule_id;
  insert into protocol_deviations (site_id, study_id, org_id, participant_id, description, deviation_date, category,
                                   severity, status, source_activity_id)
  values (p.site_id, p.study_id, p.org_id, p.id,
          format('Missed diary entry: %s, window %s to %s (UTC). Suggested by Participant360; confirm or dismiss.',
                 coalesce(v_name, 'Questionnaire'), to_char(a.window_start at time zone 'UTC', 'YYYY-MM-DD HH24:MI'),
                 to_char(a.window_end at time zone 'UTC', 'YYYY-MM-DD HH24:MI')),
          (a.window_start at time zone 'UTC')::date, 'Missed diary entry', 'Minor', 'Suggested', a.id)
  on conflict (source_activity_id) where source_activity_id is not null do nothing
  returning id into v_id;
  if v_id is not null then
    perform p360_log(p.id, 'Protocol deviation suggested', 'system', jsonb_build_object('activity_id', a.id, 'deviation_id', v_id));
  end if;
  return v_id;
end;
$$;

create or replace function site360_withdraw_suggested_deviation(p_activity uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  d protocol_deviations;
begin
  update protocol_deviations set status = 'Dismissed', review_reason = left(p_reason, 1000), reviewed_at = now(), updated_at = now()
  where source_activity_id = p_activity and status = 'Suggested'
  returning * into d;
  if d.id is not null and d.participant_id is not null then
    perform p360_log(d.participant_id, 'Suggested deviation withdrawn', 'system', jsonb_build_object('deviation_id', d.id, 'reason', p_reason));
  end if;
end;
$$;

create or replace function site360_review_deviation(p_deviation uuid, p_decision text, p_reason text) returns text
language plpgsql security definer set search_path = public as $$
declare
  d protocol_deviations;
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_status text;
begin
  select * into d from protocol_deviations where id = p_deviation for update;
  if d.id is null or auth.uid() is null or not site360_can_access_study(d.org_id, d.study_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if not p360_library_can_edit(d.org_id) then raise exception 'forbidden_deviation' using errcode = 'P0001'; end if;
  if d.status <> 'Suggested' then raise exception 'not_suggested' using errcode = 'P0001'; end if;
  if p_decision not in ('confirm', 'dismiss') then raise exception 'bad_decision' using errcode = 'P0001'; end if;
  if p_decision = 'dismiss' and (v_reason is null or length(v_reason) < 3) then raise exception 'reason_required' using errcode = 'P0001'; end if;
  if v_reason is not null and length(v_reason) > 1000 then raise exception 'bad_decision' using errcode = 'P0001'; end if;
  v_status := case p_decision when 'confirm' then 'Open' else 'Dismissed' end;
  update protocol_deviations set status = v_status, reviewed_by = auth.uid(), reviewed_by_email = jwt_email(),
    reviewed_at = now(), review_reason = v_reason, reported_by = coalesce(reported_by, auth.uid()), updated_at = now()
  where id = d.id;
  if d.participant_id is not null then
    perform p360_log(d.participant_id, case p_decision when 'confirm' then 'Suggested deviation confirmed' else 'Suggested deviation dismissed' end,
                     'staff', jsonb_build_object('deviation_id', d.id, 'reason', v_reason));
  end if;
  return v_status;
end;
$$;

-- ── Trigger: missed → suggest (only for schedules marked), completed later → withdraw ────────────────────────────
create or replace function p360_activity_deviation_link() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'missing' and old.status is distinct from 'missing' and new.schedule_id is not null
     and exists (select 1 from study_instrument_config c where c.id = new.schedule_id and c.missed_is_deviation) then
    perform site360_suggest_deviation(new.id);
  elsif new.status = 'completed' and old.status in ('missing', 'missed') then
    perform site360_withdraw_suggested_deviation(new.id, 'Entry completed later');
  end if;
  return new;
end;
$$;
drop trigger if exists p360_activity_deviation_link on participant_activities;
create trigger p360_activity_deviation_link after update of status on participant_activities
  for each row execute function p360_activity_deviation_link();

-- ── Staff reads ───────────────────────────────────────────────────────────────────────────────────────────────────
create or replace function p360_suggested_deviations(p_study uuid)
returns table (id uuid, participant_id uuid, participant_code text, activity_id uuid, description text,
               deviation_date date, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_org uuid := p360_study_org(p_study);
begin
  if v_org is null or auth.uid() is null or not site360_can_access_study(v_org, p_study) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  return query
  select d.id, d.participant_id, p.participant_code, d.source_activity_id, d.description, d.deviation_date, d.created_at
  from protocol_deviations d join participants p on p.id = d.participant_id
  where d.study_id = p_study and d.status = 'Suggested'
  order by d.created_at;
end;
$$;

-- Timeline (Part 48) now shows who entered each answer and any deviation linked to the window.
create or replace function p360_participant_timeline(p_participant uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  p participants;
begin
  if auth.uid() is null or not p360_staff_can(p_participant) then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into p from participants where id = p_participant;
  return jsonb_build_object(
    'participant', jsonb_build_object('id', p.id, 'participant_code', p.participant_code, 'full_name', p.full_name,
                                      'status', p.status, 'enrolled_at', p.enrolled_at),
    'streak', (select streak from p360_missed_streak(p.id)),
    'windows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'questionnaire', coalesce(i.name, 'Questionnaire'), 'version', v.version_label,
        'instrument_version_id', a.instrument_version_id,
        'window_start', a.window_start, 'window_end', a.window_end, 'status', a.status,
        'missing_at', a.missing_at, 'cancelled_at', a.cancelled_at, 'cancel_reason', a.cancel_reason,
        'response', (select jsonb_build_object('received_at', r.received_at_server, 'offline', r.submitted_offline,
                                               'answers', r.payload, 'entry_source', r.entry_source,
                                               'answered_at', r.entered_at_device, 'entered_by', r.entered_by_email,
                                               'site_source', r.site_source, 'site_note', r.site_note)
                     from participant_responses r where r.activity_id = a.id order by r.received_at_server limit 1),
        'followup', (select jsonb_build_object('reason', f.reason, 'contact_method', f.contact_method, 'note', f.note,
                                               'created_at', f.created_at, 'by', f.created_by_email)
                     from p360_followups f where f.activity_id = a.id),
        'deviation', (select jsonb_build_object('id', d.id, 'status', d.status, 'review_reason', d.review_reason,
                                                'reviewed_at', d.reviewed_at, 'by', d.reviewed_by_email)
                      from protocol_deviations d where d.source_activity_id = a.id),
        'items', (select jsonb_agg(jsonb_build_object('link_id', it.link_id, 'text', it.label_en, 'options', it.options_json)
                                   order by it.item_order)
                  from instrument_items it where it.instrument_version_id = a.instrument_version_id
                    and exists (select 1 from participant_responses r2 where r2.activity_id = a.id))
      ) order by a.window_start)
      from participant_activities a
      left join instrument_versions v on v.id = a.instrument_version_id
      left join instruments i on i.id = v.instrument_id
      where a.participant_id = p.id), '[]'::jsonb),
    'reviews', coalesce((
      select jsonb_agg(jsonb_build_object('note', r.note, 'created_at', r.created_at, 'by', r.created_by_email) order by r.created_at)
      from p360_pi_reviews r where r.participant_id = p.id), '[]'::jsonb)
  );
end;
$$;

-- ── Grants ────────────────────────────────────────────────────────────────────────────────────────────────────────
revoke execute on function site360_suggest_deviation(uuid) from public, anon, authenticated;
revoke execute on function site360_withdraw_suggested_deviation(uuid, text) from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array['p360_save_schedule(uuid, uuid, uuid, text, text, integer, integer, integer, time, integer, text, boolean)',
                           'p360_site_submit_response(uuid, jsonb, timestamptz, text, text)',
                           'site360_review_deviation(uuid, text, text)', 'p360_suggested_deviations(uuid)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
