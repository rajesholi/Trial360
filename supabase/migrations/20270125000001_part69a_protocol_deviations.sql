-- Part 69a (docs/part69-plan.md): Site360 protocol deviations get their own page, separate from Safety Reporting.
-- D220 protocol_deviations is read-only for app users. Every change goes through the functions below (the Site360
--      write roles: Site Coordinator, Investigator, Regulatory, System Administrator), which stamp the person and the
--      server time and write site360_audit_trail. Participant360's suggest / withdraw / review functions (Part 49) are
--      security definer and keep working.
-- D221 Statuses: Suggested and Dismissed (Part 49), Open, Under review, Closed, Voided. A deviation is never deleted:
--      it is voided with a reason. Closed needs a closing note; reopening needs a reason.
-- D222 The number (DEV-001 ...) is set by the database, per study and site, the first time a deviation counts
--      (logged by staff, or a Participant360 suggestion confirmed).
-- D223 A deviation may name the related AE (same study and site; same participant when both name one). The AE stays
--      in Safety Reporting; nothing is copied.
-- Old policies replaced (restore them to roll back): "org isolation" (ALL) and "site360 study access" (ALL).
-- Checked 2026-12-06: PROD has 0 rows in protocol_deviations.

alter table public.protocol_deviations
  add column if not exists root_cause text,
  add column if not exists ae_report_id uuid references public.ae_reports(id),
  add column if not exists row_version integer not null default 1,
  add column if not exists created_by_email text,
  add column if not exists updated_by_email text,
  add column if not exists closed_at timestamptz,
  add column if not exists closed_by uuid,
  add column if not exists closed_by_email text,
  add column if not exists close_note text,
  add column if not exists voided_at timestamptz,
  add column if not exists voided_by uuid,
  add column if not exists voided_by_email text,
  add column if not exists void_reason text;
create index if not exists protocol_deviations_study on public.protocol_deviations (study_id, site_id);
create index if not exists protocol_deviations_ae on public.protocol_deviations (ae_report_id) where ae_report_id is not null;

-- Read: the site organisation (as the other Site360 tables). Writes: only the functions below.
drop policy if exists "org isolation" on public.protocol_deviations;
drop policy if exists "site360 study access" on public.protocol_deviations;
drop policy if exists "site360 deviations read" on public.protocol_deviations;
create policy "site360 deviations read" on public.protocol_deviations for select using (org_id = current_org_id());
revoke insert, update, delete, truncate on public.protocol_deviations from public, anon, authenticated;

-- D222: number and update time from the database.
create or replace function public.protocol_deviations_stamp() returns trigger
language plpgsql set search_path = public as $$
declare
  n integer;
begin
  if tg_op = 'UPDATE' then
    new.created_at := old.created_at;
    new.updated_at := now();
    if old.deviation_number is not null then new.deviation_number := old.deviation_number; end if;
  else
    new.created_at := now();
    new.updated_at := now();
  end if;
  if new.deviation_number is null and new.status not in ('Suggested', 'Dismissed') then
    perform pg_advisory_xact_lock(hashtext('site360_deviation:' || new.study_id::text || ':' || coalesce(new.site_id::text, '')));
    select coalesce(max((substring(deviation_number from '^DEV-(\d+)$'))::integer), 0) + 1 into n
      from protocol_deviations where study_id = new.study_id and site_id is not distinct from new.site_id;
    new.deviation_number := 'DEV-' || lpad(n::text, 3, '0');
  end if;
  return new;
end;
$$;
drop trigger if exists protocol_deviations_stamp on public.protocol_deviations;
create trigger protocol_deviations_stamp before insert or update on public.protocol_deviations
  for each row execute function public.protocol_deviations_stamp();

-- Internal: the deviation, locked, checked against the caller's site for its study.
create or replace function public.site360_dev_row(p_deviation uuid, p_write boolean)
returns public.protocol_deviations
language plpgsql security definer set search_path = public as $$
declare
  d protocol_deviations;
  w record;
begin
  select * into d from protocol_deviations where id = p_deviation for update;
  if d.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into w from site360_staff_site(d.study_id, p_write);
  if w.site_id is distinct from d.site_id then raise exception 'not_found' using errcode = 'P0002'; end if;
  return d;
end;
$$;
revoke execute on function public.site360_dev_row(uuid, boolean) from public, anon, authenticated;

create or replace function public.site360_dev_summary(d public.protocol_deviations) returns text
language sql immutable as $$
  select format('%s · %s · %s · %s', coalesce(d.category, '-'), coalesce(d.severity, '-'),
                coalesce(to_char(d.deviation_date, 'YYYY-MM-DD'), '-'), left(coalesce(d.description, ''), 300))
$$;

-- Log a new deviation (p_deviation null) or edit an Open / Under review one (reason and row_version required).
create or replace function public.site360_deviation_save(p_deviation uuid, p_study uuid, p_participant uuid,
  p_date date, p_category text, p_description text, p_severity text, p_root_cause text, p_capa_required boolean,
  p_capa text, p_ae uuid, p_row_version integer, p_reason text) returns public.protocol_deviations
language plpgsql security definer set search_path = public as $$
declare
  w record;
  v_site uuid;
  v_org uuid;
  d protocol_deviations;
  old_d protocol_deviations;
  a ae_reports;
  v_desc text := trim(coalesce(p_description, ''));
begin
  if p_deviation is null then
    select * into w from site360_staff_site(p_study, true);
    v_site := w.site_id; v_org := w.org_id;
  else
    old_d := site360_dev_row(p_deviation, true);
    v_site := old_d.site_id; v_org := old_d.org_id;
    if old_d.study_id <> p_study then raise exception 'not_found' using errcode = 'P0002'; end if;
  end if;
  if length(v_desc) < 5 or length(v_desc) > 4000 then raise exception 'description_required' using errcode = 'P0001'; end if;
  if p_category is null or p_category not in ('Missed visit', 'Out-of-window visit', 'Missed assessment', 'Informed consent',
       'Eligibility', 'Investigational product', 'Missed diary entry', 'Other') then
    raise exception 'bad_category' using errcode = 'P0001';
  end if;
  if p_severity is null or p_severity not in ('Major', 'Minor') then raise exception 'bad_severity' using errcode = 'P0001'; end if;
  if p_date is null or p_date > current_date or p_date < date '2000-01-01' then raise exception 'bad_deviation_date' using errcode = 'P0001'; end if;
  if p_participant is not null and not exists (select 1 from participants where id = p_participant and study_id = p_study
       and site_id = v_site) then
    raise exception 'participant_not_in_study' using errcode = 'P0001';
  end if;
  if p_ae is not null then
    select * into a from ae_reports where id = p_ae and study_id = p_study and site_id = v_site;
    if a.id is null then raise exception 'ae_not_in_study' using errcode = 'P0001'; end if;
    if p_participant is not null and a.participant_id is not null and a.participant_id <> p_participant then
      raise exception 'ae_other_participant' using errcode = 'P0001';
    end if;
  end if;
  if length(coalesce(p_root_cause, '')) > 4000 or length(coalesce(p_capa, '')) > 4000 then
    raise exception 'description_required' using errcode = 'P0001';
  end if;

  if p_deviation is null then
    insert into protocol_deviations (site_id, study_id, org_id, participant_id, description, deviation_date, category,
      severity, root_cause, capa_required, capa_description, ae_report_id, status, reported_by, created_by_email,
      updated_by_email)
    values (v_site, p_study, v_org, p_participant, v_desc, p_date, p_category, p_severity,
      nullif(trim(coalesce(p_root_cause, '')), ''), coalesce(p_capa_required, false), nullif(trim(coalesce(p_capa, '')), ''),
      p_ae, 'Open', auth.uid(), coalesce(auth.jwt() ->> 'email', 'system'), coalesce(auth.jwt() ->> 'email', 'system'))
    returning * into d;
    perform site360_log(d.org_id, d.site_id, d.study_id, 'protocol_deviation', d.id, 'Protocol deviation logged', null,
      format('%s: %s', d.deviation_number, site360_dev_summary(d)), null);
    return d;
  end if;

  if old_d.status not in ('Open', 'Under review') then raise exception 'deviation_locked' using errcode = 'P0001'; end if;
  if old_d.row_version <> p_row_version then raise exception 'stale_record' using errcode = 'P0001'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required' using errcode = 'P0001'; end if;
  update protocol_deviations set participant_id = p_participant, description = v_desc, deviation_date = p_date,
    category = p_category, severity = p_severity, root_cause = nullif(trim(coalesce(p_root_cause, '')), ''),
    capa_required = coalesce(p_capa_required, false), capa_description = nullif(trim(coalesce(p_capa, '')), ''),
    ae_report_id = p_ae, row_version = row_version + 1, updated_by_email = coalesce(auth.jwt() ->> 'email', 'system')
   where id = old_d.id returning * into d;
  perform site360_log(d.org_id, d.site_id, d.study_id, 'protocol_deviation', d.id, 'Protocol deviation edited',
    site360_dev_summary(old_d), site360_dev_summary(d), p_reason);
  return d;
end;
$$;

-- Status: Open <-> Under review; Open / Under review -> Closed (closing note); Closed -> Open (reason).
create or replace function public.site360_deviation_set_status(p_deviation uuid, p_status text, p_note text,
  p_row_version integer) returns public.protocol_deviations
language plpgsql security definer set search_path = public as $$
declare
  d protocol_deviations;
  v_from text;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  d := site360_dev_row(p_deviation, true);
  v_from := d.status;
  if d.row_version <> p_row_version then raise exception 'stale_record' using errcode = 'P0001'; end if;
  if not ((v_from = 'Open' and p_status in ('Under review', 'Closed'))
       or (v_from = 'Under review' and p_status in ('Open', 'Closed'))
       or (v_from = 'Closed' and p_status = 'Open')) then
    raise exception 'bad_status' using errcode = 'P0001';
  end if;
  if (p_status = 'Closed' or v_from = 'Closed') and (v_note is null or length(v_note) < 3) then
    raise exception 'note_required' using errcode = 'P0001';
  end if;
  if length(coalesce(v_note, '')) > 2000 then raise exception 'note_required' using errcode = 'P0001'; end if;
  update protocol_deviations set status = p_status, row_version = row_version + 1,
    updated_by_email = coalesce(auth.jwt() ->> 'email', 'system'),
    closed_at = case when p_status = 'Closed' then now() else null end,
    closed_by = case when p_status = 'Closed' then auth.uid() else null end,
    closed_by_email = case when p_status = 'Closed' then coalesce(auth.jwt() ->> 'email', 'system') else null end,
    close_note = case when p_status = 'Closed' then v_note else null end
   where id = d.id returning * into d;
  perform site360_log(d.org_id, d.site_id, d.study_id, 'protocol_deviation', d.id,
    case when p_status = 'Closed' then 'Protocol deviation closed' when v_from = 'Closed' then 'Protocol deviation reopened'
         else 'Protocol deviation status changed' end,
    v_from, p_status, v_note);
  return d;
end;
$$;

-- Void (entered in error, duplicate ...): the row stays, with the reason.
create or replace function public.site360_deviation_void(p_deviation uuid, p_reason text, p_row_version integer)
returns public.protocol_deviations
language plpgsql security definer set search_path = public as $$
declare
  d protocol_deviations;
  v_from text;
begin
  d := site360_dev_row(p_deviation, true);
  v_from := d.status;
  if d.row_version <> p_row_version then raise exception 'stale_record' using errcode = 'P0001'; end if;
  if v_from not in ('Open', 'Under review', 'Closed') then raise exception 'bad_status' using errcode = 'P0001'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 or length(p_reason) > 2000 then raise exception 'reason_required' using errcode = 'P0001'; end if;
  update protocol_deviations set status = 'Voided', row_version = row_version + 1, voided_at = now(), voided_by = auth.uid(),
    voided_by_email = coalesce(auth.jwt() ->> 'email', 'system'), void_reason = trim(p_reason),
    updated_by_email = coalesce(auth.jwt() ->> 'email', 'system')
   where id = d.id returning * into d;
  perform site360_log(d.org_id, d.site_id, d.study_id, 'protocol_deviation', d.id, 'Protocol deviation voided', v_from,
    'Voided', p_reason);
  return d;
end;
$$;

revoke execute on function public.site360_deviation_save(uuid, uuid, uuid, date, text, text, text, text, boolean, text, uuid, integer, text) from public, anon;
revoke execute on function public.site360_deviation_set_status(uuid, text, text, integer) from public, anon;
revoke execute on function public.site360_deviation_void(uuid, text, integer) from public, anon;
grant execute on function public.site360_deviation_save(uuid, uuid, uuid, date, text, text, text, text, boolean, text, uuid, integer, text) to authenticated;
grant execute on function public.site360_deviation_set_status(uuid, text, text, integer) to authenticated;
grant execute on function public.site360_deviation_void(uuid, text, integer) to authenticated;
