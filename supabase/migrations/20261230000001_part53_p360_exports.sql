-- Part 53 (docs/part53-plan.md): Participant360 data out and KPIs. Read functions and audit entries only; no new
-- tables, no change to stored data. Every read checks study access as the caller (Site360 staff).

-- ── Certified copy: everything about one participant's entries, codes only ──────────────────────────────────────
create or replace function p360_participant_copy(p_participant uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  p participants;
  v_study text;
  v_seq bigint[];
  v_valid boolean;
begin
  if auth.uid() is null or not p360_staff_can(p_participant) then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into p from participants where id = p_participant;
  select s.study_id into v_study from studies s where s.id = p.study_id;
  select array_agg(sequence_no) into v_seq from p360_audit_trail where participant_id = p.id;
  select coalesce(bool_and(c.is_valid), true) into v_valid from verify_p360_audit_chain(p.org_id) c where c.row_sequence_no = any(coalesce(v_seq, '{}'));
  return jsonb_build_object(
    'participant', jsonb_build_object('participant_code', p.participant_code, 'study', v_study, 'study_id', p.study_id, 'status', p.status, 'enrolled_at', p.enrolled_at),
    'generated_at', now(), 'generated_by', jwt_email(), 'audit_chain_valid', v_valid,
    'windows', coalesce((select jsonb_agg(jsonb_build_object(
        'window_id', a.id, 'questionnaire', coalesce(i.name, 'Questionnaire'), 'version', v.version_label, 'window_start', a.window_start,
        'window_end', a.window_end, 'status', a.status, 'completed_at', a.completed_at, 'missing_at', a.missing_at, 'cancelled_at', a.cancelled_at,
        'cancel_reason', a.cancel_reason) order by a.window_start)
      from participant_activities a left join instrument_versions v on v.id = a.instrument_version_id left join instruments i on i.id = v.instrument_id
      where a.participant_id = p.id), '[]'::jsonb),
    'entries', coalesce((select jsonb_agg(jsonb_build_object(
        'response_id', r.id, 'window_id', r.activity_id, 'questionnaire', coalesce(i.name, 'Questionnaire'), 'version', v.version_label,
        'received_at', r.received_at_server, 'answered_at', r.entered_at_device, 'entry_source', coalesce(r.entry_source, 'participant'),
        'entered_by', r.entered_by_email, 'site_source', r.site_source, 'offline', r.submitted_offline,
        'question_id', it.link_id, 'question', it.label_en, 'original', r.payload -> it.link_id, 'in_force', e.ans -> it.link_id,
        'corrected', (r.payload -> it.link_id) is distinct from (e.ans -> it.link_id)) order by r.received_at_server, it.item_order)
      from participant_responses r
      cross join lateral (select p360_effective_answers(r.id) as ans) e
      join instrument_items it on it.instrument_version_id = r.instrument_version_id and it.item_type <> 'display'
                               and (r.payload ? it.link_id or e.ans ? it.link_id)
      left join instrument_versions v on v.id = r.instrument_version_id left join instruments i on i.id = v.instrument_id
      where r.participant_id = p.id), '[]'::jsonb),
    'corrections', coalesce((select jsonb_agg(jsonb_build_object(
        'correction_id', c.id, 'response_id', c.original_response_id, 'changes', c.changes, 'reason', c.reason, 'raised_by', c.actor_type,
        'raised_by_email', c.raised_by_email, 'source_note', c.source_note, 'noticed_on', c.noticed_on, 'late', c.late, 'late_reason', c.late_reason,
        'state', c.review_state, 'created_at', c.created_at, 'decided_by', c.decided_by_email, 'decided_at', c.decided_at,
        'decision_reason', c.decision_reason) order by c.created_at)
      from participant_response_corrections c where c.participant_id = p.id), '[]'::jsonb),
    'followups', coalesce((select jsonb_agg(jsonb_build_object('window_id', f.activity_id, 'reason', f.reason, 'contact_method', f.contact_method,
        'note', f.note, 'created_at', f.created_at, 'by', f.created_by_email) order by f.created_at)
      from p360_followups f where f.participant_id = p.id), '[]'::jsonb),
    'pi_reviews', coalesce((select jsonb_agg(jsonb_build_object('note', v.note, 'created_at', v.created_at, 'by', v.created_by_email) order by v.created_at)
      from p360_pi_reviews v where v.participant_id = p.id), '[]'::jsonb),
    'alerts', coalesce((select jsonb_agg(jsonb_build_object('alert_id', a.id, 'response_id', a.response_id, 'level', a.level, 'label', a.label,
        'created_at', a.created_at, 'due_at', a.due_at, 'acknowledged_at', a.acknowledged_at, 'acknowledged_by', a.acknowledged_by_email,
        'escalated_at', a.escalated_at, 'closed_at', a.closed_at, 'closed_by', a.closed_by_email, 'outcome', a.outcome, 'close_note', a.close_note)
        order by a.created_at)
      from p360_alerts a where a.participant_id = p.id), '[]'::jsonb),
    'reminders', coalesce((select jsonb_agg(jsonb_build_object('window_id', n.activity_id, 'kind', n.kind, 'status', n.status, 'reason', n.reason,
        'scheduled_for', n.scheduled_for, 'sent_at', n.sent_at) order by n.scheduled_for)
      from participant_notifications n where n.participant_id = p.id and n.activity_id is not null), '[]'::jsonb),
    'audit_trail', coalesce((select jsonb_agg(jsonb_build_object('sequence_no', t.sequence_no, 'created_at', t.created_at, 'action', t.action,
        'actor_type', t.actor_type, 'actor_email', t.actor_email, 'detail', t.detail, 'prev_hash', t.prev_hash, 'record_hash', t.record_hash)
        order by t.sequence_no)
      from p360_audit_trail t where t.participant_id = p.id), '[]'::jsonb)
  );
end;
$$;

-- ── Study export: one row per answer (and one per window without an answer), codes only ─────────────────────────
create or replace function p360_study_export(p_study uuid)
returns table (participant_code text, questionnaire text, version text, window_start timestamptz, window_end timestamptz, window_status text,
               received_at timestamptz, answered_at timestamptz, entry_source text, submitted_offline boolean, question_id text, question text,
               answer text, original_answer text, corrected boolean)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_org uuid := p360_study_org(p_study);
begin
  if v_org is null or auth.uid() is null or not site360_can_access_study(v_org, p_study) then raise exception 'not_found' using errcode = 'P0002'; end if;
  return query
  select p.participant_code, coalesce(i.name, 'Questionnaire'), v.version_label, a.window_start, a.window_end, a.status,
    r.received_at_server, r.entered_at_device, case when r.id is null then null else coalesce(r.entry_source, 'participant') end, r.submitted_offline,
    it.link_id, it.label_en, e.ans ->> it.link_id, r.payload ->> it.link_id,
    case when r.id is null then null else (r.payload -> it.link_id) is distinct from (e.ans -> it.link_id) end
  from participant_activities a
  join participants p on p.id = a.participant_id
  left join instrument_versions v on v.id = a.instrument_version_id
  left join instruments i on i.id = v.instrument_id
  left join lateral (select * from participant_responses r0 where r0.activity_id = a.id order by r0.received_at_server limit 1) r on true
  left join lateral (select p360_effective_answers(r.id) as ans) e on r.id is not null
  left join instrument_items it on r.id is not null and it.instrument_version_id = r.instrument_version_id and it.item_type <> 'display'
                                and (r.payload ? it.link_id or e.ans ? it.link_id)
  where a.study_id = p_study
  order by p.participant_code, a.window_start, it.item_order;
end;
$$;

-- ── KPIs (D24) ───────────────────────────────────────────────────────────────────────────────────────────────────
-- Weekdays after the first date up to and including the second.
create or replace function p360_business_days(p_from timestamptz, p_to timestamptz) returns integer
language sql immutable as $$
  select count(*)::int from generate_series(p_from::date + 1, p_to::date, interval '1 day') d where extract(isodow from d) < 6
$$;

create or replace function p360_kpis(p_study uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_org uuid := p360_study_org(p_study);
begin
  if v_org is null or auth.uid() is null or not site360_can_access_study(v_org, p_study) then raise exception 'not_found' using errcode = 'P0002'; end if;
  return jsonb_build_object(
    'weeks', coalesce((select jsonb_agg(jsonb_build_object('week', w.week, 'closed', w.closed, 'completed', w.completed) order by w.week)
      from (select date_trunc('week', a.window_end at time zone 'UTC')::date as week, count(*)::int as closed,
                   count(*) filter (where a.status = 'completed')::int as completed
            from participant_activities a
            where a.study_id = p_study and a.status in ('completed', 'missing') and a.window_end < now()
              and a.window_end >= date_trunc('week', now() at time zone 'UTC') - interval '7 weeks'
            group by 1) w), '[]'::jsonb),
    'followup', (select jsonb_build_object(
        'on_time', count(*) filter (where f.created_at is not null and p360_business_days(a.missing_at, f.created_at) <= 2)::int,
        'late', count(*) filter (where (f.created_at is not null and p360_business_days(a.missing_at, f.created_at) > 2)
                                    or (f.created_at is null and p360_business_days(a.missing_at, now()) > 2))::int,
        'waiting', count(*) filter (where f.created_at is null and p360_business_days(a.missing_at, now()) <= 2)::int)
      from participant_activities a left join p360_followups f on f.activity_id = a.id
      where a.study_id = p_study and a.status = 'missing' and a.missing_at > now() - interval '90 days'),
    'alerts', (select jsonb_build_object(
        'median_minutes_to_acknowledge', round((percentile_cont(0.5) within group (order by extract(epoch from (al.acknowledged_at - al.created_at)) / 60)
                                         filter (where al.acknowledged_at is not null))::numeric, 0),
        'acknowledged', count(*) filter (where al.acknowledged_at is not null)::int,
        'open_unacknowledged', count(*) filter (where al.acknowledged_at is null and al.closed_at is null)::int)
      from p360_alerts al where al.study_id = p_study and al.created_at > now() - interval '90 days'),
    'no_sync', (select count(*)::int from p360_followup_overview(p_study) o where o.no_sync_flag),
    'corrections', (select jsonb_build_object(
        'median_hours_to_decide', round((percentile_cont(0.5) within group (order by extract(epoch from (c.decided_at - c.created_at)) / 3600)
                                  filter (where c.decided_at is not null))::numeric, 1),
        'decided', count(*) filter (where c.decided_at is not null)::int,
        'waiting', count(*) filter (where c.review_state = 'pending')::int)
      from participant_response_corrections c where c.study_id = p_study and c.created_at > now() - interval '90 days'),
    'reminders', (select jsonb_build_object(
        'sent', count(*) filter (where n.status = 'sent')::int, 'failed', count(*) filter (where n.status = 'failed')::int,
        'skipped', count(*) filter (where n.status = 'skipped')::int)
      from participant_notifications n where n.study_id = p_study and n.created_at > now() - interval '30 days')
  );
end;
$$;

-- ── Audit of exports, and the recent list ────────────────────────────────────────────────────────────────────────
create or replace function p360_log_export(p_study uuid, p_participant uuid, p_kind text, p_rows integer, p_sha256 text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := p360_study_org(p_study);
begin
  if v_org is null or auth.uid() is null or not site360_can_access_study(v_org, p_study) then raise exception 'not_found' using errcode = 'P0002'; end if;
  if p_kind not in ('copy', 'study') or p_sha256 !~ '^[0-9a-f]{64}$' or coalesce(p_rows, -1) < 0 then raise exception 'bad_export' using errcode = 'P0001'; end if;
  if p_kind = 'copy' then
    if p_participant is null or not p360_staff_can(p_participant) or not exists (select 1 from participants where id = p_participant and study_id = p_study) then
      raise exception 'not_found' using errcode = 'P0002';
    end if;
    perform p360_log(p_participant, 'Certified copy generated', 'staff', jsonb_build_object('sha256', p_sha256, 'rows', p_rows), auth.uid(), jwt_email());
  else
    insert into p360_audit_trail (org_id, study_id, action, actor_type, actor_id, actor_email, detail, sequence_no, prev_hash, record_hash)
    values (v_org, p_study, 'Study data exported', 'staff', auth.uid(), jwt_email(), jsonb_build_object('sha256', p_sha256, 'rows', p_rows), 0, '', '');
  end if;
end;
$$;

create or replace function p360_export_list(p_study uuid)
returns table (created_at timestamptz, action text, participant_code text, actor_email text, sha256 text, row_count integer)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_org uuid := p360_study_org(p_study);
begin
  if v_org is null or auth.uid() is null or not site360_can_access_study(v_org, p_study) then raise exception 'not_found' using errcode = 'P0002'; end if;
  return query
  select t.created_at, t.action, p.participant_code, t.actor_email, t.detail ->> 'sha256', (t.detail ->> 'rows')::int
  from p360_audit_trail t left join participants p on p.id = t.participant_id
  where t.study_id = p_study and t.action in ('Certified copy generated', 'Study data exported')
  order by t.created_at desc limit 20;
end;
$$;

-- ── Grants ────────────────────────────────────────────────────────────────────────────────────────────────────────
do $$
declare f text;
begin
  foreach f in array array['p360_participant_copy(uuid)', 'p360_study_export(uuid)', 'p360_kpis(uuid)',
                           'p360_log_export(uuid, uuid, text, integer, text)', 'p360_export_list(uuid)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  execute 'revoke execute on function p360_business_days(timestamptz, timestamptz) from public, anon, authenticated';
end $$;
