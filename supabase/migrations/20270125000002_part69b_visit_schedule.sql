-- Part 69b (docs/part69-plan.md): participant visit dates from the study's approved visit plan.
-- D224 The schedule rules (cycle length, what the next cycle counts from, follow-up repeats, the kind of each visit)
--      live in the Part 68 visit plan content, so they are versioned and approved by the PI with it. A version may
--      now be approved with visits and no assessments ("schedule only": dates, no worksheets).
-- D225 Estimated dates are computed by the app from the approved plan (lib/site360/visitSchedule.ts); only what a
--      person enters is stored here: the appointment, the date the visit was done, missed / not done, a prep note.
--      The target date and window are a snapshot of what the rule said when the person saved (written by the API).
-- D226 One live record per participant and occurrence (C3.<visit key>, V.<visit key>, F2.<visit key>). Corrections
--      void the record with a reason; nothing is deleted by app users. Every save is audited in site360_audit_trail
--      with the old and new value, the reason, the person and the server time.
-- D227 A reason is required when an appointment changes, a date is outside the window, a done date is corrected, or
--      a visit is marked missed or not done. Done dates can't be in the future (server date).

-- ---------------------------------------------------------------------------------------------------------------
-- D224: approval no longer needs assessments (the API still checks every visit that lists assessments).
create or replace function public.site360_vp_approve(p_version uuid, p_row_version integer, p_proof uuid)
returns public.visit_plan_versions
language plpgsql security definer set search_path = public as $$
declare
  v visit_plan_versions;
  old_v visit_plan_versions;
  v_meaning constant text := 'I approve these source documents for use at this site and confirm they match the protocol.';
begin
  v := site360_vp_version(p_version, false);
  if not site360_is_study_pi(v.org_id, v.study_id) then raise exception 'pi_only' using errcode = '42501'; end if;
  if v.status <> 'draft' then raise exception 'not_draft' using errcode = 'P0001'; end if;
  if v.row_version <> p_row_version then raise exception 'stale_version' using errcode = 'P0001'; end if;
  if jsonb_array_length(v.content -> 'visits') = 0 then
    raise exception 'plan_empty' using errcode = 'P0001';
  end if;
  update isf_reauth_proofs set used_at = now()
   where id = p_proof and user_id = auth.uid() and purpose = 'source_docs_approve' and used_at is null
     and created_at > now() - interval '5 minutes';
  if not found then raise exception 'proof_expired' using errcode = '42501'; end if;

  select * into old_v from visit_plan_versions where plan_id = v.plan_id and status = 'approved' for update;
  if old_v.id is not null then
    update visit_plan_versions set status = 'retired', retired_at = now() where id = old_v.id;
    perform site360_log(old_v.org_id, old_v.site_id, old_v.study_id, 'visit_plan_version', old_v.id,
      'Source documents version retired', 'Approved', format('Replaced by version %s', v.version_no), null);
  end if;
  update visit_plan_versions set status = 'approved', approved_by = auth.uid(),
    approved_by_email = coalesce(auth.jwt() ->> 'email', 'system'), approved_at = now(), approval_proof_id = p_proof,
    approval_meaning = v_meaning
   where id = v.id returning * into v;
  perform site360_log(v.org_id, v.site_id, v.study_id, 'visit_plan_version', v.id, 'Source documents approved by PI',
    format('Draft version %s', v.version_no), format('Approved: %s. Meaning: %s', site360_vp_counts(v.content), v_meaning), null);
  return v;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
create table if not exists public.participant_visits (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  site_id uuid not null references public.sites(id),
  study_id uuid not null references public.studies(id),
  participant_id uuid not null references public.participants(id),
  plan_version_id uuid not null references public.visit_plan_versions(id),
  occurrence_key text not null check (occurrence_key ~ '^[A-Za-z0-9._-]{1,100}$'),
  visit_key text not null,
  label text not null check (length(label) between 1 and 200),
  target_date date,
  window_start date,
  window_end date,
  appointment_date date,
  done_on date,
  status text not null default 'planned' check (status in ('planned', 'booked', 'done', 'missed', 'not_done')),
  reason text,
  prep_note text check (prep_note is null or length(prep_note) <= 1000),
  row_version integer not null default 1,
  created_by uuid,
  created_by_email text,
  created_at timestamptz not null default now(),
  updated_by uuid,
  updated_by_email text,
  updated_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by uuid,
  voided_by_email text,
  void_reason text
);
create unique index if not exists participant_visits_one_live on public.participant_visits (participant_id, occurrence_key) where voided_at is null;
create index if not exists participant_visits_study on public.participant_visits (study_id, site_id);
alter table public.participant_visits enable row level security;
drop policy if exists "site360 participant visits read" on public.participant_visits;
create policy "site360 participant visits read" on public.participant_visits for select using (org_id = current_org_id());
revoke insert, update, delete, truncate on public.participant_visits from public, anon, authenticated;

-- Record what happened to one visit occurrence. p_action: book | done | missed | not_done | note | void.
create or replace function public.site360_visit_record(p_participant uuid, p_version uuid, p_occurrence text,
  p_visit_key text, p_label text, p_target date, p_window_start date, p_window_end date, p_action text, p_date date,
  p_reason text, p_note text, p_row_version integer) returns public.participant_visits
language plpgsql security definer set search_path = public as $$
declare
  p participants;
  v visit_plan_versions;
  w record;
  r participant_visits;
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_out boolean := false;
  v_status text;
  v_what text;
  v_old text;
  v_new text;
  v_email text := coalesce(auth.jwt() ->> 'email', 'system');
begin
  select * into p from participants where id = p_participant;
  if p.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into w from site360_staff_site(p.study_id, true);
  if p.site_id is distinct from w.site_id then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into v from visit_plan_versions where id = p_version and study_id = p.study_id and site_id = p.site_id
     and status in ('approved', 'retired');
  if v.id is null then raise exception 'schedule_not_approved' using errcode = 'P0001'; end if;
  if not exists (select 1 from jsonb_array_elements(v.content -> 'visits') e where e ->> 'key' = p_visit_key) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if p_action is null or p_action not in ('book', 'done', 'missed', 'not_done', 'note', 'void') then
    raise exception 'bad_action' using errcode = 'P0001';
  end if;
  if p_occurrence is null or p_occurrence !~ '^[A-Za-z0-9._-]{1,100}$' or length(coalesce(trim(p_label), '')) not between 1 and 200 then
    raise exception 'bad_action' using errcode = 'P0001';
  end if;
  if length(coalesce(v_reason, '')) > 1000 or length(coalesce(v_note, '')) > 1000 then raise exception 'too_long' using errcode = 'P0001'; end if;

  select * into r from participant_visits where participant_id = p.id and occurrence_key = p_occurrence and voided_at is null for update;
  if r.id is not null and r.row_version is distinct from p_row_version then raise exception 'stale_record' using errcode = 'P0001'; end if;
  if r.id is null and p_action = 'void' then raise exception 'not_found' using errcode = 'P0002'; end if;
  if p_action in ('book', 'done') then
    v_out := p_date is not null and ((p_window_start is not null and p_date < p_window_start) or (p_window_end is not null and p_date > p_window_end));
  end if;

  if p_action = 'book' then
    if site360_status_key(p.status) in ('withdrawn', 'screen_failed', 'completed', 'lost_to_follow_up') then
      raise exception 'participant_ended' using errcode = 'P0001';
    end if;
    if p_date is null or p_date < current_date - 1 or p_date > current_date + 3650 then raise exception 'bad_visit_date' using errcode = 'P0001'; end if;
    if r.status = 'done' then raise exception 'visit_done' using errcode = 'P0001'; end if;
    if (v_out or (r.appointment_date is not null and r.appointment_date <> p_date)) and (v_reason is null or length(v_reason) < 3) then
      raise exception 'reason_required' using errcode = 'P0001';
    end if;
    v_status := 'booked';
    v_what := case when r.appointment_date is null then 'Visit booked' else 'Visit appointment changed' end;
    v_old := case when r.appointment_date is null then null else format('Appointment %s', r.appointment_date) end;
    v_new := format('Appointment %s%s', p_date, case when v_out then ' (outside the window)' else '' end);
  elsif p_action = 'done' then
    if p_date is null or p_date > current_date or p_date < date '2000-01-01' then raise exception 'bad_done_date' using errcode = 'P0001'; end if;
    if (v_out or (r.done_on is not null and r.done_on <> p_date) or r.status in ('missed', 'not_done')) and (v_reason is null or length(v_reason) < 3) then
      raise exception 'reason_required' using errcode = 'P0001';
    end if;
    v_status := 'done';
    v_what := case when r.done_on is null then 'Visit recorded as done' else 'Visit done date corrected' end;
    v_old := case when r.id is null then null else format('%s%s', initcap(replace(r.status, '_', ' ')), case when r.done_on is null then '' else format(' on %s', r.done_on) end) end;
    v_new := format('Done on %s%s', p_date, case when v_out then ' (outside the window)' else '' end);
  elsif p_action in ('missed', 'not_done') then
    if v_reason is null or length(v_reason) < 3 then raise exception 'reason_required' using errcode = 'P0001'; end if;
    if r.status = 'done' then raise exception 'visit_done' using errcode = 'P0001'; end if;
    v_status := p_action;
    v_what := case when p_action = 'missed' then 'Visit marked missed' else 'Visit marked not done' end;
    v_old := case when r.id is null then null else initcap(replace(r.status, '_', ' ')) end;
    v_new := case when p_action = 'missed' then 'Missed' else 'Not done' end;
  elsif p_action = 'note' then
    v_status := coalesce(r.status, 'planned');
    v_what := 'Visit prep note';
    v_old := r.prep_note;
    v_new := coalesce(v_note, '(removed)');
  else -- void
    if v_reason is null or length(v_reason) < 3 then raise exception 'reason_required' using errcode = 'P0001'; end if;
    update participant_visits set voided_at = now(), voided_by = auth.uid(), voided_by_email = v_email, void_reason = v_reason,
      row_version = row_version + 1, updated_by = auth.uid(), updated_by_email = v_email, updated_at = now()
     where id = r.id returning * into r;
    perform site360_log(r.org_id, r.site_id, r.study_id, 'participant_visit', r.id, 'Visit record voided',
      format('%s: %s', r.label, r.status), 'Voided', v_reason);
    return r;
  end if;

  if r.id is null then
    insert into participant_visits (org_id, site_id, study_id, participant_id, plan_version_id, occurrence_key, visit_key, label,
      target_date, window_start, window_end, appointment_date, done_on, status, reason, prep_note, created_by, created_by_email,
      created_at, updated_by, updated_by_email, updated_at)
    values (p.org_id, p.site_id, p.study_id, p.id, v.id, p_occurrence, p_visit_key, trim(p_label), p_target, p_window_start,
      p_window_end, case when p_action = 'book' then p_date end, case when p_action = 'done' then p_date end, v_status,
      case when p_action = 'note' then null else v_reason end, case when p_action = 'note' then v_note end,
      auth.uid(), v_email, now(), auth.uid(), v_email, now())
    returning * into r;
  else
    update participant_visits set
      plan_version_id = case when p_action = 'note' then plan_version_id else v.id end,
      label = case when p_action = 'note' then label else trim(p_label) end,
      target_date = case when p_action = 'note' then target_date else p_target end,
      window_start = case when p_action = 'note' then window_start else p_window_start end,
      window_end = case when p_action = 'note' then window_end else p_window_end end,
      appointment_date = case when p_action = 'book' then p_date else appointment_date end,
      done_on = case when p_action = 'done' then p_date else done_on end,
      status = v_status,
      reason = case when p_action = 'note' then reason else v_reason end,
      prep_note = case when p_action = 'note' then v_note else prep_note end,
      row_version = row_version + 1, updated_by = auth.uid(), updated_by_email = v_email, updated_at = now()
     where id = r.id returning * into r;
  end if;
  perform site360_log(r.org_id, r.site_id, r.study_id, 'participant_visit', r.id, v_what,
    case when v_old is null then null else format('%s: %s', r.label, v_old) end, format('%s: %s', r.label, v_new), v_reason);
  return r;
end;
$$;
revoke execute on function public.site360_visit_record(uuid, uuid, text, text, text, date, date, date, text, date, text, text, integer) from public, anon;
grant execute on function public.site360_visit_record(uuid, uuid, text, text, text, date, date, date, text, date, text, text, integer) to authenticated;
