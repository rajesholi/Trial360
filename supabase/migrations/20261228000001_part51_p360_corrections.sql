-- Part 51 (docs/part51-plan.md): Participant360 corrections as data change requests (D12; EMA 2023 Annex 5; JSCDM
-- 2023 eCOA data changes). Answers are never overwritten: a request records the question(s), the correct answer, who
-- raised it (participant or staff with a source note), the date the mistake was noticed; an Investigator who did not
-- raise it approves or rejects. The corrected answers are shown next to the original. Nothing is deleted.

-- ── Study setting: how long participants may report a mistake ────────────────────────────────────────────────────
create table if not exists p360_study_settings (
  study_id uuid primary key references studies(id),
  org_id uuid not null references organizations(id),
  correction_days integer not null default 7 check (correction_days between 1 and 60),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table p360_study_settings enable row level security;
drop policy if exists "study staff read" on p360_study_settings;
create policy "study staff read" on p360_study_settings for select using (site360_can_access_study(org_id, study_id));

create or replace function p360_correction_days(p_study uuid) returns integer
language sql stable security definer set search_path = public as $$
  select coalesce((select correction_days from p360_study_settings where study_id = p_study), 7)
$$;

-- ── The request table (was unused, 0 rows) ───────────────────────────────────────────────────────────────────────
alter table participant_response_corrections alter column id set default gen_random_uuid();
alter table participant_response_corrections alter column created_at set default now();
alter table participant_response_corrections alter column review_state set default 'pending';
alter table participant_response_corrections add column if not exists org_id uuid references organizations(id);
alter table participant_response_corrections add column if not exists study_id uuid references studies(id);
alter table participant_response_corrections add column if not exists participant_id uuid references participants(id);
alter table participant_response_corrections add column if not exists changes jsonb;
alter table participant_response_corrections add column if not exists raised_by_email text;
alter table participant_response_corrections add column if not exists source_note text;
alter table participant_response_corrections add column if not exists noticed_on date;
alter table participant_response_corrections add column if not exists late boolean not null default false;
alter table participant_response_corrections add column if not exists late_reason text;
alter table participant_response_corrections add column if not exists decided_by uuid;
alter table participant_response_corrections add column if not exists decided_by_email text;
alter table participant_response_corrections add column if not exists decided_at timestamptz;
alter table participant_response_corrections add column if not exists decision_reason text;
alter table participant_response_corrections drop constraint if exists prc_state_check;
alter table participant_response_corrections add constraint prc_state_check check (review_state in ('pending', 'approved', 'rejected'));
alter table participant_response_corrections drop constraint if exists prc_actor_check;
alter table participant_response_corrections add constraint prc_actor_check check (actor_type in ('participant', 'staff'));
create unique index if not exists prc_one_pending on participant_response_corrections (original_response_id) where review_state = 'pending';
create index if not exists prc_study on participant_response_corrections (study_id, review_state, created_at);

alter table participant_response_corrections enable row level security;
do $$
declare pol record;
begin
  for pol in select polname from pg_policy where polrelid = 'public.participant_response_corrections'::regclass loop
    execute format('drop policy %I on participant_response_corrections', pol.polname);
  end loop;
end $$;
create policy "study staff read" on participant_response_corrections for select using (site360_can_access_study(org_id, study_id));
create policy "participant reads own" on participant_response_corrections for select using (participant_id in (select participant_self_ids()));
revoke insert, update, delete on participant_response_corrections from anon, authenticated;

-- Only the decision may change, once, from pending. Never deleted except by the service role (test cleanup).
create or replace function p360_correction_guard() returns trigger
language plpgsql set search_path = public as $$
declare
  v_keep text[] := array['review_state', 'decided_by', 'decided_by_email', 'decided_at', 'decision_reason'];
begin
  if tg_op = 'DELETE' then
    if auth.uid() is null then return old; end if;
    raise exception 'participant_response_corrections: delete is not allowed';
  end if;
  if old.review_state <> 'pending' then raise exception 'participant_response_corrections: a decided request can''t change'; end if;
  if (to_jsonb(new) - v_keep) <> (to_jsonb(old) - v_keep) then raise exception 'participant_response_corrections: only the decision can change'; end if;
  return new;
end;
$$;
drop trigger if exists p360_correction_guard on participant_response_corrections;
create trigger p360_correction_guard before update or delete on participant_response_corrections
  for each row execute function p360_correction_guard();

-- ── Answers in force: the latest approved correction, else the original ──────────────────────────────────────────
create or replace function p360_effective_answers(p_response uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select c.corrected_payload from participant_response_corrections c
     where c.original_response_id = p_response and c.review_state = 'approved' order by c.decided_at desc limit 1),
    (select payload from participant_responses where id = p_response))
$$;

-- ── Safety rules (Part 50), shared by new answers and approved corrections ───────────────────────────────────────
create or replace function p360_raise_alerts(p_response uuid, p_answers jsonb) returns integer
language plpgsql security definer set search_path = public as $$
declare
  resp participant_responses;
  p participants;
  r p360_alert_rules;
  st p360_alert_settings;
  v_id uuid;
  n integer := 0;
begin
  select * into resp from participant_responses where id = p_response;
  select * into p from participants where id = resp.participant_id;
  if p.id is null then return 0; end if;
  select * into st from p360_alert_settings where study_id = p.study_id;
  for r in select * from p360_alert_rules where study_id = p.study_id and instrument_version_id = resp.instrument_version_id and active loop
    if p360_rule_matches(r.operator, r.value, p_answers -> r.link_id) then
      insert into p360_alerts (org_id, study_id, participant_id, response_id, rule_id, level, label, due_at)
        values (p.org_id, p.study_id, p.id, resp.id, r.id, r.level, r.label, now() + make_interval(hours => coalesce(st.close_hours, 24)))
        on conflict (response_id, rule_id) do nothing
        returning id into v_id;
      if v_id is not null then
        perform p360_log(p.id, 'Safety alert raised', 'system', jsonb_build_object('alert_id', v_id, 'rule_id', r.id, 'level', r.level, 'response_id', resp.id));
        perform p360_queue_alert_mail(v_id, 'new');
        n := n + 1;
      end if;
    end if;
  end loop;
  return n;
end;
$$;

create or replace function p360_evaluate_alerts() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform p360_raise_alerts(new.id, new.payload);
  return new;
end;
$$;

-- ── Raise a request (participant or staff) ───────────────────────────────────────────────────────────────────────
create or replace function p360_request_correction(p_response uuid, p_changes jsonb, p_reason text, p_noticed_on date,
                                                   p_source_note text default null, p_late_reason text default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  resp participant_responses;
  p participants;
  v_self boolean;
  v_days integer;
  v_late boolean;
  v_merged jsonb;
  v_reason text := trim(coalesce(p_reason, ''));
  v_source text := nullif(trim(coalesce(p_source_note, '')), '');
  v_late_reason text := nullif(trim(coalesce(p_late_reason, '')), '');
  k text;
  v_id uuid;
begin
  select * into resp from participant_responses where id = p_response;
  if resp.id is null or auth.uid() is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into p from participants where id = resp.participant_id;
  v_self := resp.participant_id in (select participant_self_ids());
  if not v_self then
    if not p360_staff_can(resp.participant_id) then raise exception 'not_found' using errcode = 'P0002'; end if;
    if not p360_library_can_edit(p.org_id) then raise exception 'forbidden_correction' using errcode = 'P0001'; end if;
  end if;
  if exists (select 1 from participant_response_corrections c where c.original_response_id = resp.id and c.review_state = 'pending') then
    raise exception 'correction_pending' using errcode = 'P0001';
  end if;
  if length(v_reason) < 3 or length(v_reason) > 2000 then raise exception 'reason_required' using errcode = 'P0001'; end if;
  if p_noticed_on is null or p_noticed_on > (now() at time zone 'UTC')::date + 1 or p_noticed_on < (resp.received_at_server at time zone 'UTC')::date - 1 then
    raise exception 'bad_noticed_on' using errcode = 'P0001';
  end if;
  if p_changes is null or jsonb_typeof(p_changes) <> 'object' or p_changes = '{}'::jsonb then raise exception 'bad_correction' using errcode = 'P0001'; end if;
  for k in select jsonb_object_keys(p_changes) loop
    if not exists (select 1 from instrument_items where instrument_version_id = resp.instrument_version_id and link_id = k) then
      raise exception 'bad_correction' using errcode = 'P0001';
    end if;
  end loop;
  -- Corrected answers = answers in force with the changes applied (a null change clears an answer); they must pass
  -- the questionnaire's own checks, exactly like a new entry.
  v_merged := jsonb_strip_nulls(p360_effective_answers(resp.id) || p_changes);
  if v_merged = p360_effective_answers(resp.id) then raise exception 'no_change' using errcode = 'P0001'; end if;
  perform p360_check_answers(resp.instrument_version_id, v_merged);

  v_days := p360_correction_days(p.study_id);
  v_late := now() > resp.received_at_server + make_interval(days => v_days);
  if v_self then
    if v_late then raise exception 'correction_too_late' using errcode = 'P0001'; end if;
  else
    if v_source is null or length(v_source) < 10 or length(v_source) > 2000 then raise exception 'source_required' using errcode = 'P0001'; end if;
    if v_late and (v_late_reason is null or length(v_late_reason) < 3) then raise exception 'late_reason_required' using errcode = 'P0001'; end if;
  end if;

  insert into participant_response_corrections (original_response_id, corrected_payload, changes, reason, actor_id, actor_type,
    raised_by_email, review_state, org_id, study_id, participant_id, source_note, noticed_on, late, late_reason)
  values (resp.id, v_merged, p_changes, v_reason, auth.uid(), case when v_self then 'participant' else 'staff' end,
    jwt_email(), 'pending', p.org_id, p.study_id, p.id, v_source, p_noticed_on, v_late and not v_self, case when v_late then v_late_reason end)
  returning id into v_id;
  perform p360_log(p.id, 'Correction requested', case when v_self then 'participant' else 'staff' end,
    jsonb_build_object('correction_id', v_id, 'response_id', resp.id, 'changes', p_changes, 'reason', v_reason,
                       'noticed_on', p_noticed_on, 'source_note', v_source, 'late', v_late and not v_self));
  return v_id;
end;
$$;

-- ── Decide (Investigator, not the requester) ─────────────────────────────────────────────────────────────────────
create or replace function p360_decide_correction(p_correction uuid, p_decision text, p_reason text) returns text
language plpgsql security definer set search_path = public as $$
declare
  c participant_response_corrections;
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_state text;
  v_alerts integer := 0;
begin
  select * into c from participant_response_corrections where id = p_correction for update;
  if c.id is null or auth.uid() is null or not site360_can_access_study(c.org_id, c.study_id) then raise exception 'not_found' using errcode = 'P0002'; end if;
  if not p360_library_can_publish(c.org_id) then raise exception 'forbidden_correction_decision' using errcode = 'P0001'; end if;
  if c.actor_id = auth.uid() then raise exception 'own_correction' using errcode = 'P0001'; end if;
  if c.review_state <> 'pending' then raise exception 'correction_decided' using errcode = 'P0001'; end if;
  if p_decision not in ('approve', 'reject') then raise exception 'bad_decision' using errcode = 'P0001'; end if;
  if p_decision = 'reject' and (v_reason is null or length(v_reason) < 3) then raise exception 'reason_required' using errcode = 'P0001'; end if;
  if v_reason is not null and length(v_reason) > 2000 then raise exception 'reason_required' using errcode = 'P0001'; end if;
  v_state := case p_decision when 'approve' then 'approved' else 'rejected' end;
  update participant_response_corrections set review_state = v_state, decided_by = auth.uid(), decided_by_email = jwt_email(),
    decided_at = now(), decision_reason = v_reason where id = c.id;
  if v_state = 'approved' then v_alerts := p360_raise_alerts(c.original_response_id, c.corrected_payload); end if;
  perform p360_log(c.participant_id, case v_state when 'approved' then 'Correction approved' else 'Correction rejected' end, 'staff',
    jsonb_build_object('correction_id', c.id, 'response_id', c.original_response_id, 'reason', v_reason, 'alerts_raised', v_alerts));
  return v_state;
end;
$$;

create or replace function p360_save_correction_days(p_study uuid, p_days integer) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := p360_study_org(p_study);
begin
  if v_org is null or not site360_can_access_study(v_org, p_study) then raise exception 'not_found' using errcode = 'P0002'; end if;
  if not p360_library_can_publish(v_org) then raise exception 'forbidden_correction_decision' using errcode = 'P0001'; end if;
  if coalesce(p_days, 0) not between 1 and 60 then raise exception 'bad_correction_days' using errcode = 'P0001'; end if;
  insert into p360_study_settings (study_id, org_id, correction_days, updated_at, updated_by) values (p_study, v_org, p_days, now(), auth.uid())
    on conflict (study_id) do update set correction_days = excluded.correction_days, updated_at = now(), updated_by = auth.uid();
  perform p360_log_org(v_org, 'Correction time limit set', jsonb_build_object('study_id', p_study, 'days', p_days));
end;
$$;

-- ── Staff list ───────────────────────────────────────────────────────────────────────────────────────────────────
create or replace function p360_correction_list(p_study uuid)
returns table (id uuid, participant_id uuid, participant_code text, response_id uuid, questionnaire text, window_start timestamptz,
               received_at timestamptz, changes jsonb, before jsonb, reason text, actor_type text, raised_by_email text, source_note text,
               noticed_on date, late boolean, late_reason text, review_state text, created_at timestamptz, decided_by_email text,
               decided_at timestamptz, decision_reason text, raised_by_me boolean, items jsonb)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_org uuid := p360_study_org(p_study);
begin
  if v_org is null or auth.uid() is null or not site360_can_access_study(v_org, p_study) then raise exception 'not_found' using errcode = 'P0002'; end if;
  return query
  select c.id, c.participant_id, p.participant_code, c.original_response_id, coalesce(i.name, 'Questionnaire'), a.window_start,
    r.received_at_server, c.changes,
    (select jsonb_object_agg(k, r.payload -> k) from jsonb_object_keys(c.changes) k),
    c.reason, c.actor_type, c.raised_by_email, c.source_note, c.noticed_on, c.late, c.late_reason, c.review_state, c.created_at,
    c.decided_by_email, c.decided_at, c.decision_reason, c.actor_id = auth.uid(),
    (select jsonb_agg(jsonb_build_object('link_id', it.link_id, 'text', it.label_en, 'options', it.options_json))
     from instrument_items it where it.instrument_version_id = r.instrument_version_id and c.changes ? it.link_id)
  from participant_response_corrections c
  join participants p on p.id = c.participant_id
  join participant_responses r on r.id = c.original_response_id
  left join participant_activities a on a.id = r.activity_id
  left join instrument_versions v on v.id = r.instrument_version_id
  left join instruments i on i.id = v.instrument_id
  where c.study_id = p_study
  order by (c.review_state = 'pending') desc, c.created_at desc
  limit 500;
end;
$$;

-- ── Timeline (Part 48/49) with corrections: the answers in force and every request on each entry ────────────────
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
    'correction_days', p360_correction_days(p.study_id),
    'windows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'questionnaire', coalesce(i.name, 'Questionnaire'), 'version', v.version_label,
        'instrument_version_id', a.instrument_version_id,
        'window_start', a.window_start, 'window_end', a.window_end, 'status', a.status,
        'missing_at', a.missing_at, 'cancelled_at', a.cancelled_at, 'cancel_reason', a.cancel_reason,
        'response', (select jsonb_build_object('id', r.id, 'received_at', r.received_at_server, 'offline', r.submitted_offline,
                                               'answers', r.payload, 'answers_in_force', p360_effective_answers(r.id),
                                               'entry_source', r.entry_source, 'answered_at', r.entered_at_device,
                                               'entered_by', r.entered_by_email, 'site_source', r.site_source, 'site_note', r.site_note,
                                               'corrections', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'state', c.review_state,
                                                  'changes', c.changes, 'reason', c.reason, 'actor_type', c.actor_type, 'by', c.raised_by_email,
                                                  'created_at', c.created_at, 'decided_by', c.decided_by_email, 'decided_at', c.decided_at,
                                                  'decision_reason', c.decision_reason) order by c.created_at)
                                                  from participant_response_corrections c where c.original_response_id = r.id), '[]'::jsonb))
                     from participant_responses r where r.activity_id = a.id order by r.received_at_server limit 1),
        'followup', (select jsonb_build_object('reason', f.reason, 'contact_method', f.contact_method, 'note', f.note,
                                               'created_at', f.created_at, 'by', f.created_by_email)
                     from p360_followups f where f.activity_id = a.id),
        'deviation', (select jsonb_build_object('id', d.id, 'status', d.status, 'review_reason', d.review_reason,
                                                'reviewed_at', d.reviewed_at, 'by', d.reviewed_by_email)
                      from protocol_deviations d where d.source_activity_id = a.id),
        'items', (select jsonb_agg(jsonb_build_object('link_id', it.link_id, 'text', it.label_en, 'type', it.item_type, 'options', it.options_json)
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

-- ── Participant: own recent entries, the answers in force and any requests (portal "Report a mistake") ───────────
create or replace function p360_my_entries() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'response_id', r.id, 'activity_id', r.activity_id, 'questionnaire', coalesce(i.name, 'Questionnaire'),
    'received_at', r.received_at_server, 'answers_in_force', p360_effective_answers(r.id),
    'can_report', now() <= r.received_at_server + make_interval(days => p360_correction_days(p.study_id))
                  and not exists (select 1 from participant_response_corrections c where c.original_response_id = r.id and c.review_state = 'pending'),
    'corrections', coalesce((select jsonb_agg(jsonb_build_object('state', c.review_state, 'changes', c.changes, 'created_at', c.created_at,
                     'decided_at', c.decided_at) order by c.created_at)
                   from participant_response_corrections c where c.original_response_id = r.id), '[]'::jsonb),
    'items', (select jsonb_agg(jsonb_build_object('link_id', it.link_id, 'en', it.label_en, 'es', it.label_es, 'type', it.item_type,
                     'options', it.options_json, 'min', it.min_value, 'max', it.max_value) order by it.item_order)
              from instrument_items it where it.instrument_version_id = r.instrument_version_id and it.item_type <> 'display')
  ) order by r.received_at_server desc), '[]'::jsonb)
  from participant_responses r
  join participants p on p.id = r.participant_id
  left join instrument_versions v on v.id = r.instrument_version_id
  left join instruments i on i.id = v.instrument_id
  where r.participant_id in (select participant_self_ids())
    and r.received_at_server > now() - interval '60 days'
$$;

-- ── Grants ────────────────────────────────────────────────────────────────────────────────────────────────────────
do $$
declare f text;
begin
  foreach f in array array['p360_request_correction(uuid, jsonb, text, date, text, text)', 'p360_decide_correction(uuid, text, text)',
                           'p360_save_correction_days(uuid, integer)', 'p360_correction_list(uuid)', 'p360_my_entries()',
                           'p360_correction_days(uuid)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array['p360_raise_alerts(uuid, jsonb)', 'p360_effective_answers(uuid)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end $$;
