-- Fix 29 (compliance W2, Part 69b): the visit target date and window can no longer come from the caller.
-- D233 The server works out each occurrence's target and window from the approved plan (lib/site360/visitSchedule.ts)
--      and writes them, with the user, participant, occurrence and plan version, into site360_visit_windows: a
--      single-use proof that lasts 5 minutes. Only the server (service role) can write or read that table.
--      site360_visit_record takes the proof id and uses only the values in it, so a site user who calls the function
--      directly can't send a wider window and avoid the "reason needed outside the window" rule (D227).
--      Same pattern as the reauth proofs used for signatures.
-- D234 (N3) Booking a visit that was marked missed or not done needs a reason.
-- N2: site360_dev_summary gets a fixed search_path.
-- The old 13-argument site360_visit_record is dropped (a function only; no table or data is touched).
-- Rollback: re-run site360_visit_record from 20270125000002 and drop site360_visit_windows and the new function.

create table if not exists public.site360_visit_windows (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  user_id uuid not null,
  participant_id uuid not null references public.participants(id),
  plan_version_id uuid not null references public.visit_plan_versions(id),
  occurrence_key text not null,
  visit_key text not null,
  label text not null,
  target_date date,
  window_start date,
  window_end date,
  created_at timestamptz not null default now(),
  used_at timestamptz
);
alter table public.site360_visit_windows enable row level security;
-- No policies: browsers can't see or write proofs. The server writes them with the service role after it has
-- checked who the user is.
revoke all on public.site360_visit_windows from public, anon, authenticated;

drop function if exists public.site360_visit_record(uuid, uuid, text, text, text, date, date, date, text, date, text, text, integer);

-- Record what happened to one visit occurrence. p_action: book | done | missed | not_done | note | void.
create or replace function public.site360_visit_record(p_proof uuid, p_participant uuid, p_occurrence text, p_action text,
  p_date date, p_reason text, p_note text, p_row_version integer) returns public.participant_visits
language plpgsql security definer set search_path = public as $$
declare
  p participants;
  v visit_plan_versions;
  w record;
  x site360_visit_windows;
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
  -- The server's proof for this user, participant and occurrence; used once.
  update site360_visit_windows set used_at = now()
   where id = p_proof and user_id = auth.uid() and participant_id = p.id and occurrence_key = p_occurrence
     and used_at is null and created_at > now() - interval '5 minutes'
  returning * into x;
  if x.id is null then raise exception 'visit_proof_expired' using errcode = 'P0001'; end if;
  select * into v from visit_plan_versions where id = x.plan_version_id and study_id = p.study_id and site_id = p.site_id
     and status in ('approved', 'retired');
  if v.id is null then raise exception 'schedule_not_approved' using errcode = 'P0001'; end if;
  if not exists (select 1 from jsonb_array_elements(v.content -> 'visits') e where e ->> 'key' = x.visit_key) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if p_action is null or p_action not in ('book', 'done', 'missed', 'not_done', 'note', 'void') then
    raise exception 'bad_action' using errcode = 'P0001';
  end if;
  if x.occurrence_key !~ '^[A-Za-z0-9._-]{1,100}$' or length(coalesce(trim(x.label), '')) not between 1 and 200 then
    raise exception 'bad_action' using errcode = 'P0001';
  end if;
  if length(coalesce(v_reason, '')) > 1000 or length(coalesce(v_note, '')) > 1000 then raise exception 'too_long' using errcode = 'P0001'; end if;

  select * into r from participant_visits where participant_id = p.id and occurrence_key = x.occurrence_key and voided_at is null for update;
  if r.id is not null and r.row_version is distinct from p_row_version then raise exception 'stale_record' using errcode = 'P0001'; end if;
  if r.id is null and p_action = 'void' then raise exception 'not_found' using errcode = 'P0002'; end if;
  if p_action in ('book', 'done') then
    v_out := p_date is not null and ((x.window_start is not null and p_date < x.window_start) or (x.window_end is not null and p_date > x.window_end));
  end if;

  if p_action = 'book' then
    if site360_status_key(p.status) in ('withdrawn', 'screen_failed', 'completed', 'lost_to_follow_up') then
      raise exception 'participant_ended' using errcode = 'P0001';
    end if;
    if p_date is null or p_date < current_date - 1 or p_date > current_date + 3650 then raise exception 'bad_visit_date' using errcode = 'P0001'; end if;
    if r.status = 'done' then raise exception 'visit_done' using errcode = 'P0001'; end if;
    if (v_out or (r.appointment_date is not null and r.appointment_date <> p_date) or r.status in ('missed', 'not_done'))
       and (v_reason is null or length(v_reason) < 3) then
      raise exception 'reason_required' using errcode = 'P0001';
    end if;
    v_status := 'booked';
    v_what := case when r.appointment_date is null then 'Visit booked' else 'Visit appointment changed' end;
    v_old := case when r.id is null then null
                  when r.status in ('missed', 'not_done') then initcap(replace(r.status, '_', ' '))
                  when r.appointment_date is null then null else format('Appointment %s', r.appointment_date) end;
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
    values (p.org_id, p.site_id, p.study_id, p.id, v.id, x.occurrence_key, x.visit_key, trim(x.label), x.target_date, x.window_start,
      x.window_end, case when p_action = 'book' then p_date end, case when p_action = 'done' then p_date end, v_status,
      case when p_action = 'note' then null else v_reason end, case when p_action = 'note' then v_note end,
      auth.uid(), v_email, now(), auth.uid(), v_email, now())
    returning * into r;
  else
    update participant_visits set
      plan_version_id = case when p_action = 'note' then plan_version_id else v.id end,
      label = case when p_action = 'note' then label else trim(x.label) end,
      target_date = case when p_action = 'note' then target_date else x.target_date end,
      window_start = case when p_action = 'note' then window_start else x.window_start end,
      window_end = case when p_action = 'note' then window_end else x.window_end end,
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
revoke execute on function public.site360_visit_record(uuid, uuid, text, text, date, text, text, integer) from public, anon;
grant execute on function public.site360_visit_record(uuid, uuid, text, text, date, text, text, integer) to authenticated;

-- N2: fixed search_path.
create or replace function public.site360_dev_summary(d public.protocol_deviations) returns text
language sql immutable set search_path = public as $$
  select format('%s · %s · %s · %s', coalesce(d.category, '-'), coalesce(d.severity, '-'),
                coalesce(to_char(d.deviation_date, 'YYYY-MM-DD'), '-'), left(coalesce(d.description, ''), 300))
$$;
