-- Part 62c (docs/part62-plan.md): safety follow-up and the SAE 24-hour clock.
-- D235 ae_reports is read-only for app users. Every write goes through the functions below (Site360 write roles),
--      which stamp the person and server time and write site360_audit_trail. The Fix 22 stamp trigger stays.
-- D236 Statuses: Open, Closed, Voided. Edit only while Open (reason). Close needs the outcome and a closing note, and
--      for an SAE "sponsor notified" first. Reopen needs a reason. Void (entered in error) needs a reason. Never deleted.
-- D237 SAE clock: awareness_at is entered by the site (a clinical time, not in the future); sponsor_due_at =
--      awareness + 24 h, set by the database. sponsor_notified_at / method / reference are entered; who and when it was
--      recorded come from the server. A correction needs a reason.
-- D238 An SAE needs its seriousness criterion (sae_category). Outcome and relatedness come from fixed lists.
-- D239 ae_followups: append-only notes on an Open event (person and server time).
-- D240 AE number: the site's own, or AE-001, AE-002 ... per study and site when left blank.
-- Old policies replaced (restore them to roll back): "org isolation" (ALL) and "site360 study access" (ALL), both
--   using (site360 org / study access); insert and update were granted to authenticated.
-- Checked 2026-12-07: PROD has 0 rows in ae_reports.

alter table public.ae_reports
  add column if not exists awareness_at timestamptz,
  add column if not exists sponsor_due_at timestamptz,
  add column if not exists sponsor_notified_at timestamptz,
  add column if not exists sponsor_notified_method text,
  add column if not exists sponsor_reference text,
  add column if not exists sponsor_notified_by uuid,
  add column if not exists sponsor_notified_by_email text,
  add column if not exists sponsor_notified_recorded_at timestamptz,
  add column if not exists row_version integer not null default 1,
  add column if not exists created_by_email text,
  add column if not exists updated_by uuid,
  add column if not exists updated_by_email text,
  add column if not exists closed_at timestamptz,
  add column if not exists closed_by uuid,
  add column if not exists closed_by_email text,
  add column if not exists close_note text,
  add column if not exists voided_at timestamptz,
  add column if not exists voided_by uuid,
  add column if not exists voided_by_email text,
  add column if not exists void_reason text;
create index if not exists ae_reports_study_site on public.ae_reports (study_id, site_id);
alter table public.ae_reports enable row level security;

drop policy if exists "org isolation" on public.ae_reports;
drop policy if exists "site360 study access" on public.ae_reports;
drop policy if exists "site360 safety read" on public.ae_reports;
create policy "site360 safety read" on public.ae_reports for select using (org_id = current_org_id());
revoke insert, update, delete, truncate on public.ae_reports from public, anon, authenticated;

-- D239
create table if not exists public.ae_followups (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  site_id uuid not null references public.sites(id),
  study_id uuid not null references public.studies(id),
  ae_id uuid not null references public.ae_reports(id),
  note text not null check (length(note) between 3 and 4000),
  created_by uuid,
  created_by_email text,
  created_at timestamptz not null default now()
);
create index if not exists ae_followups_ae on public.ae_followups (ae_id, created_at);
alter table public.ae_followups enable row level security;
drop policy if exists "site360 ae followups read" on public.ae_followups;
create policy "site360 ae followups read" on public.ae_followups for select using (org_id = current_org_id());
revoke insert, update, delete, truncate on public.ae_followups from public, anon, authenticated;

-- Internal: the AE, locked, checked against the caller's site for its study (write role).
create or replace function public.site360_ae_row(p_ae uuid) returns public.ae_reports
language plpgsql security definer set search_path = public as $$
declare a ae_reports; w record;
begin
  select * into a from ae_reports where id = p_ae for update;
  if a.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into w from site360_staff_site(a.study_id, true);
  if w.site_id is distinct from a.site_id then raise exception 'not_found' using errcode = 'P0002'; end if;
  return a;
end $$;
revoke execute on function public.site360_ae_row(uuid) from public, anon, authenticated;

-- The audit text of an event: every field a person can change, so an edit always shows what changed.
create or replace function public.site360_ae_summary(a public.ae_reports) returns text
language sql stable set search_path = public as $$
  select concat_ws(' · ', coalesce(a.ae_number, 'AE'),
    'Participant ' || coalesce((select participant_code from participants where id = a.participant_id), a.participant_id::text, '-'),
    coalesce(a.description, ''),
    'Severity ' || coalesce(a.severity, '-'), 'Relatedness ' || coalesce(a.relatedness, '-'),
    'Outcome ' || coalesce(a.outcome, '-'), 'Onset ' || coalesce(to_char(a.onset_date, 'YYYY-MM-DD'), '-'),
    case when a.is_serious then format('SAE (%s), aware %s', coalesce(a.sae_category, '-'),
      coalesce(to_char(a.awareness_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI "UTC"'), '-')) else 'Not serious' end,
    case when a.sponsor_notified_at is not null then format('Sponsor notified %s by %s',
      to_char(a.sponsor_notified_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI "UTC"'), a.sponsor_notified_method) end,
    case when a.narrative is not null then 'Narrative: ' || a.narrative end)
$$;
revoke execute on function public.site360_ae_summary(public.ae_reports) from public, anon, authenticated;

-- Report a new event (p_ae null) or edit an Open one (reason and row_version).
create or replace function public.site360_ae_save(p_ae uuid, p_study uuid, p_participant uuid, p_ae_number text,
  p_description text, p_onset date, p_severity text, p_relatedness text, p_outcome text, p_is_serious boolean,
  p_sae_category text, p_awareness timestamptz, p_narrative text, p_row_version integer, p_reason text)
returns public.ae_reports
language plpgsql security definer set search_path = public as $$
declare
  w record; v_site uuid; v_org uuid;
  a ae_reports; old_a ae_reports;
  v_desc text := trim(coalesce(p_description, ''));
  v_num text := nullif(trim(coalesce(p_ae_number, '')), '');
  v_serious boolean := coalesce(p_is_serious, false);
  v_email text := coalesce(auth.jwt() ->> 'email', 'system');
  n integer;
begin
  if p_ae is null then
    select * into w from site360_staff_site(p_study, true);
    v_site := w.site_id; v_org := w.org_id;
  else
    old_a := site360_ae_row(p_ae);
    v_site := old_a.site_id; v_org := old_a.org_id;
    if old_a.study_id <> p_study then raise exception 'not_found' using errcode = 'P0002'; end if;
    if old_a.status <> 'Open' then raise exception 'ae_locked' using errcode = 'P0001'; end if;
    if p_row_version is null or old_a.row_version <> p_row_version then raise exception 'stale_record' using errcode = 'P0001'; end if;
    if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required' using errcode = 'P0001'; end if;
  end if;
  if p_participant is null or not exists (select 1 from participants where id = p_participant and study_id = p_study and site_id = v_site) then
    raise exception 'participant_not_in_study' using errcode = 'P0001';
  end if;
  if length(v_desc) < 3 or length(v_desc) > 4000 then raise exception 'ae_description_required' using errcode = 'P0001'; end if;
  if v_num is not null and (length(v_num) > 40 or v_num !~ '^[A-Za-z0-9._/-]+$') then raise exception 'bad_ae_number' using errcode = 'P0001'; end if;
  if p_onset is not null and (p_onset > current_date or p_onset < date '2000-01-01') then raise exception 'bad_onset_date' using errcode = 'P0001'; end if;
  if p_severity is null or p_severity not in ('Mild', 'Moderate', 'Severe', 'Life-threatening', 'Fatal') then raise exception 'bad_ae_value' using errcode = 'P0001'; end if;
  if p_relatedness is null or p_relatedness not in ('Unrelated', 'Unlikely', 'Possible', 'Probable', 'Definite') then raise exception 'bad_ae_value' using errcode = 'P0001'; end if;
  if p_outcome is not null and p_outcome not in ('Recovered', 'Recovering', 'Not recovered', 'Recovered with sequelae', 'Fatal', 'Unknown') then
    raise exception 'bad_ae_value' using errcode = 'P0001';
  end if;
  if v_serious then
    if p_sae_category is null or p_sae_category not in ('Death', 'Life-threatening', 'Hospitalisation', 'Disability', 'Congenital anomaly', 'Important medical event') then
      raise exception 'sae_category_required' using errcode = 'P0001';
    end if;
    if p_awareness is null or p_awareness > now() + interval '5 minutes' or p_awareness < timestamptz '2000-01-01' then
      raise exception 'awareness_required' using errcode = 'P0001';
    end if;
    if p_onset is not null and p_awareness < p_onset::timestamptz - interval '1 day' then raise exception 'awareness_before_onset' using errcode = 'P0001'; end if;
    -- Once the sponsor was told, awareness can't move after that time (the late / on-time result would change silently).
    if old_a.sponsor_notified_at is not null and p_awareness > old_a.sponsor_notified_at + interval '1 minute' then
      raise exception 'awareness_after_notified' using errcode = 'P0001';
    end if;
  end if;
  if length(coalesce(p_narrative, '')) > 8000 then raise exception 'too_long' using errcode = 'P0001'; end if;
  if v_num is not null and exists (select 1 from ae_reports where study_id = p_study and site_id = v_site and ae_number = v_num
       and status <> 'Voided' and id is distinct from p_ae) then
    raise exception 'ae_number_in_use' using errcode = 'P0001';
  end if;

  if p_ae is null then
    if v_num is null then
      perform pg_advisory_xact_lock(hashtext('site360_ae:' || p_study::text || ':' || v_site::text));
      select coalesce(max((substring(ae_number from '^AE-(\d+)$'))::integer), 0) + 1 into n
        from ae_reports where study_id = p_study and site_id = v_site;
      v_num := 'AE-' || lpad(n::text, 3, '0');
    end if;
    insert into ae_reports (org_id, site_id, study_id, participant_id, ae_number, description, onset_date, severity, relatedness,
      outcome, is_serious, sae_category, awareness_at, sponsor_due_at, narrative, status, created_by_email, updated_by, updated_by_email)
    values (v_org, v_site, p_study, p_participant, v_num, v_desc, p_onset, p_severity, p_relatedness, p_outcome, v_serious,
      case when v_serious then p_sae_category end, case when v_serious then p_awareness end,
      case when v_serious then p_awareness + interval '24 hours' end, nullif(trim(coalesce(p_narrative, '')), ''), 'Open',
      v_email, auth.uid(), v_email)
    returning * into a;
    perform site360_log(a.org_id, a.site_id, a.study_id, 'ae_report', a.id, case when a.is_serious then 'SAE reported' else 'AE reported' end,
      null, site360_ae_summary(a), null);
    return a;
  end if;

  update ae_reports set participant_id = p_participant, ae_number = coalesce(v_num, old_a.ae_number), description = v_desc,
    onset_date = p_onset, severity = p_severity, relatedness = p_relatedness, outcome = p_outcome, is_serious = v_serious,
    sae_category = case when v_serious then p_sae_category end, awareness_at = case when v_serious then p_awareness end,
    sponsor_due_at = case when v_serious then p_awareness + interval '24 hours' end,
    -- Downgraded to a non-serious AE: the notification is cleared (kept in the audit entry's old value).
    sponsor_notified_at = case when v_serious then sponsor_notified_at end,
    sponsor_notified_method = case when v_serious then sponsor_notified_method end,
    sponsor_reference = case when v_serious then sponsor_reference end,
    sponsor_notified_by = case when v_serious then sponsor_notified_by end,
    sponsor_notified_by_email = case when v_serious then sponsor_notified_by_email end,
    sponsor_notified_recorded_at = case when v_serious then sponsor_notified_recorded_at end,
    narrative = nullif(trim(coalesce(p_narrative, '')), ''), row_version = row_version + 1,
    updated_by = auth.uid(), updated_by_email = v_email
   where id = old_a.id returning * into a;
  perform site360_log(a.org_id, a.site_id, a.study_id, 'ae_report', a.id,
    case when a.is_serious and not old_a.is_serious then 'AE upgraded to SAE'
         when old_a.is_serious and not a.is_serious then 'SAE downgraded to AE' else 'AE edited' end,
    site360_ae_summary(old_a), site360_ae_summary(a), p_reason);
  return a;
end $$;

-- D237: record (or correct, with a reason) when and how the sponsor was told about an SAE.
create or replace function public.site360_ae_sponsor_notified(p_ae uuid, p_notified_at timestamptz, p_method text,
  p_reference text, p_reason text, p_row_version integer) returns public.ae_reports
language plpgsql security definer set search_path = public as $$
declare a ae_reports; old_a ae_reports; v_email text := coalesce(auth.jwt() ->> 'email', 'system');
begin
  old_a := site360_ae_row(p_ae);
  if p_row_version is null or old_a.row_version <> p_row_version then raise exception 'stale_record' using errcode = 'P0001'; end if;
  if not old_a.is_serious then raise exception 'not_serious' using errcode = 'P0001'; end if;
  if old_a.status <> 'Open' then raise exception 'ae_locked' using errcode = 'P0001'; end if;
  if p_notified_at is null or p_notified_at > now() + interval '5 minutes' or p_notified_at < old_a.awareness_at - interval '1 minute' then
    raise exception 'bad_notified_at' using errcode = 'P0001';
  end if;
  if p_method is null or p_method not in ('Email', 'Phone', 'Fax', 'EDC or safety portal', 'Other') then raise exception 'bad_ae_value' using errcode = 'P0001'; end if;
  if length(coalesce(p_reference, '')) > 200 then raise exception 'too_long' using errcode = 'P0001'; end if;
  if old_a.sponsor_notified_at is not null and length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required' using errcode = 'P0001'; end if;
  update ae_reports set sponsor_notified_at = p_notified_at, sponsor_notified_method = p_method,
    sponsor_reference = nullif(trim(coalesce(p_reference, '')), ''), sponsor_notified_by = auth.uid(),
    sponsor_notified_by_email = v_email, sponsor_notified_recorded_at = now(), row_version = row_version + 1,
    updated_by = auth.uid(), updated_by_email = v_email
   where id = old_a.id returning * into a;
  perform site360_log(a.org_id, a.site_id, a.study_id, 'ae_report', a.id,
    case when old_a.sponsor_notified_at is null then 'Sponsor notified of SAE' else 'Sponsor notification corrected' end,
    case when old_a.sponsor_notified_at is null then null else format('%s by %s', to_char(old_a.sponsor_notified_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI "UTC"'), old_a.sponsor_notified_method) end,
    format('%s: %s by %s%s%s', a.ae_number, to_char(a.sponsor_notified_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI "UTC"'), a.sponsor_notified_method,
      case when a.sponsor_reference is null then '' else ', ref ' || a.sponsor_reference end,
      case when a.sponsor_notified_at > a.sponsor_due_at then ' (after the 24-hour deadline)' else ' (within 24 hours)' end),
    nullif(trim(coalesce(p_reason, '')), ''));
  return a;
end $$;

-- D239: a follow-up note on an Open event.
create or replace function public.site360_ae_add_followup(p_ae uuid, p_note text) returns public.ae_followups
language plpgsql security definer set search_path = public as $$
declare a ae_reports; f ae_followups; v_note text := trim(coalesce(p_note, ''));
begin
  a := site360_ae_row(p_ae);
  if a.status <> 'Open' then raise exception 'ae_locked' using errcode = 'P0001'; end if;
  if length(v_note) < 3 or length(v_note) > 4000 then raise exception 'note_required' using errcode = 'P0001'; end if;
  insert into ae_followups (org_id, site_id, study_id, ae_id, note, created_by, created_by_email, created_at)
  values (a.org_id, a.site_id, a.study_id, a.id, v_note, auth.uid(), coalesce(auth.jwt() ->> 'email', 'system'), now())
  returning * into f;
  update ae_reports set updated_by = auth.uid(), updated_by_email = coalesce(auth.jwt() ->> 'email', 'system') where id = a.id;
  perform site360_log(a.org_id, a.site_id, a.study_id, 'ae_report', a.id, 'AE follow-up added', null,
    format('%s: %s', a.ae_number, left(v_note, 1000)), null);
  return f;
end $$;

-- D236: close (outcome + note; SAE: sponsor notified), reopen (reason), void (reason).
create or replace function public.site360_ae_set_status(p_ae uuid, p_status text, p_note text, p_row_version integer)
returns public.ae_reports
language plpgsql security definer set search_path = public as $$
declare a ae_reports; old_a ae_reports; v_note text := nullif(trim(coalesce(p_note, '')), ''); v_email text := coalesce(auth.jwt() ->> 'email', 'system');
begin
  old_a := site360_ae_row(p_ae);
  if p_row_version is null or old_a.row_version <> p_row_version then raise exception 'stale_record' using errcode = 'P0001'; end if;
  if not ((old_a.status = 'Open' and p_status in ('Closed', 'Voided')) or (old_a.status in ('Closed', 'Resolved') and p_status in ('Open', 'Voided'))) then
    raise exception 'bad_status' using errcode = 'P0001';
  end if;
  if v_note is null or length(v_note) < 3 then raise exception 'note_required' using errcode = 'P0001'; end if;
  if length(v_note) > 2000 then raise exception 'too_long' using errcode = 'P0001'; end if;
  if p_status = 'Closed' then
    -- The sponsor report is the more urgent gap, so it is named first.
    if old_a.is_serious and old_a.sponsor_notified_at is null then raise exception 'sponsor_not_notified' using errcode = 'P0001'; end if;
    if old_a.outcome is null then raise exception 'outcome_required' using errcode = 'P0001'; end if;
  end if;
  update ae_reports set status = p_status, row_version = row_version + 1, updated_by = auth.uid(), updated_by_email = v_email,
    closed_at = case when p_status = 'Closed' then now() when p_status = 'Voided' then closed_at else null end,
    closed_by = case when p_status = 'Closed' then auth.uid() when p_status = 'Voided' then closed_by else null end,
    closed_by_email = case when p_status = 'Closed' then v_email when p_status = 'Voided' then closed_by_email else null end,
    close_note = case when p_status = 'Closed' then v_note when p_status = 'Voided' then close_note else null end,
    voided_at = case when p_status = 'Voided' then now() end,
    voided_by = case when p_status = 'Voided' then auth.uid() end,
    voided_by_email = case when p_status = 'Voided' then v_email end,
    void_reason = case when p_status = 'Voided' then v_note end
   where id = old_a.id returning * into a;
  perform site360_log(a.org_id, a.site_id, a.study_id, 'ae_report', a.id,
    case p_status when 'Closed' then 'AE closed' when 'Voided' then 'AE voided' else 'AE reopened' end,
    old_a.status, format('%s: %s', a.ae_number, p_status), v_note);
  return a;
end $$;

revoke execute on function public.site360_ae_save(uuid, uuid, uuid, text, text, date, text, text, text, boolean, text, timestamptz, text, integer, text) from public, anon;
revoke execute on function public.site360_ae_sponsor_notified(uuid, timestamptz, text, text, text, integer) from public, anon;
revoke execute on function public.site360_ae_add_followup(uuid, text) from public, anon;
revoke execute on function public.site360_ae_set_status(uuid, text, text, integer) from public, anon;
grant execute on function public.site360_ae_save(uuid, uuid, uuid, text, text, date, text, text, text, boolean, text, timestamptz, text, integer, text) to authenticated;
grant execute on function public.site360_ae_sponsor_notified(uuid, timestamptz, text, text, text, integer) to authenticated;
grant execute on function public.site360_ae_add_followup(uuid, text) to authenticated;
grant execute on function public.site360_ae_set_status(uuid, text, text, integer) to authenticated;
