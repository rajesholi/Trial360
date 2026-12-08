-- Part 62b (docs/part62-plan.md): monitoring visits and their action items.
-- D241 monitoring_visits and monitoring_action_items are read-only for app users. Writes go through the functions
--      below (Site360 write roles), which stamp the person and server time and write site360_audit_trail.
-- D242 Visit statuses: Scheduled, Confirmed, Completed, Report Finalized, Cancelled. A date change on a booked visit
--      needs a reason; Completed needs the actual date and the findings; Report Finalized needs the follow-up letter
--      date; Cancelled needs a reason. Nothing is deleted.
-- D243 Action items: on a visit that isn't cancelled; owner from the study team (site360_task_assignee, D231); closed
--      with a resolution, reopened with a reason.
-- Old policies replaced (restore them to roll back): "org isolation" (ALL) and "site360 study access" (ALL) on both
--   tables; insert and update were granted to authenticated.
-- Checked 2026-12-07: both tables have 0 rows on PROD and DEV, no triggers, no check constraints.

alter table public.monitoring_visits
  add column if not exists findings text,
  add column if not exists letter_received_on date,
  add column if not exists row_version integer not null default 1,
  add column if not exists created_by uuid,
  add column if not exists created_by_email text,
  add column if not exists updated_by uuid,
  add column if not exists updated_by_email text,
  add column if not exists completed_at timestamptz,
  add column if not exists completed_by_email text,
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancelled_by uuid,
  add column if not exists cancel_reason text;
alter table public.monitoring_action_items
  add column if not exists assigned_to_name text,
  add column if not exists resolution text,
  add column if not exists resolved_by uuid,
  add column if not exists resolved_by_email text,
  add column if not exists row_version integer not null default 1,
  add column if not exists created_by uuid,
  add column if not exists created_by_email text,
  add column if not exists updated_at timestamptz,
  add column if not exists updated_by_email text;
create index if not exists monitoring_visits_study_site on public.monitoring_visits (study_id, site_id);
create index if not exists monitoring_action_items_visit on public.monitoring_action_items (visit_id);

drop policy if exists "org isolation" on public.monitoring_visits;
drop policy if exists "site360 study access" on public.monitoring_visits;
drop policy if exists "site360 monitoring read" on public.monitoring_visits;
create policy "site360 monitoring read" on public.monitoring_visits for select using (org_id = current_org_id());
drop policy if exists "org isolation" on public.monitoring_action_items;
drop policy if exists "site360 study access" on public.monitoring_action_items;
drop policy if exists "site360 monitoring items read" on public.monitoring_action_items;
create policy "site360 monitoring items read" on public.monitoring_action_items for select using (org_id = current_org_id());
revoke insert, update, delete, truncate on public.monitoring_visits, public.monitoring_action_items from public, anon, authenticated;

-- Internal: the visit, locked, checked against the caller's site for its study (write role).
create or replace function public.site360_mv_row(p_visit uuid) returns public.monitoring_visits
language plpgsql security definer set search_path = public as $$
declare v monitoring_visits; w record;
begin
  select * into v from monitoring_visits where id = p_visit for update;
  if v.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into w from site360_staff_site(v.study_id, true);
  if w.site_id is distinct from v.site_id then raise exception 'not_found' using errcode = 'P0002'; end if;
  return v;
end $$;
revoke execute on function public.site360_mv_row(uuid) from public, anon, authenticated;

create or replace function public.site360_mv_summary(v public.monitoring_visits) returns text
language sql stable set search_path = public as $$
  select concat_ws(' · ', coalesce(v.visit_type, '-'), 'Planned ' || coalesce(to_char(v.scheduled_date, 'YYYY-MM-DD'), '-'),
    'CRA ' || coalesce(nullif(v.cra_name, ''), '-'), nullif(v.cra_email, ''), nullif(v.notes, ''))
$$;
-- The full notes go into the audit (compliance review 62b: a cut-off value could hide a change).
revoke execute on function public.site360_mv_summary(public.monitoring_visits) from public, anon, authenticated;

-- Schedule a visit (p_visit null) or change a Scheduled / Confirmed one (a date change needs a reason).
create or replace function public.site360_mv_save(p_visit uuid, p_study uuid, p_type text, p_date date, p_cra_name text,
  p_cra_email text, p_notes text, p_row_version integer, p_reason text) returns public.monitoring_visits
language plpgsql security definer set search_path = public as $$
declare
  w record; v monitoring_visits; old_v monitoring_visits;
  v_email text := coalesce(auth.jwt() ->> 'email', 'system');
  v_cra_email text := nullif(lower(trim(coalesce(p_cra_email, ''))), '');
begin
  if p_type is null or p_type not in ('Site initiation', 'Interim monitoring', 'Remote monitoring', 'Close-out') then
    raise exception 'bad_visit_type' using errcode = 'P0001';
  end if;
  if p_date is null or p_date < date '2000-01-01' or p_date > current_date + 1095 then raise exception 'bad_monitoring_date' using errcode = 'P0001'; end if;
  if length(coalesce(p_cra_name, '')) > 200 or length(coalesce(p_notes, '')) > 4000 then raise exception 'too_long' using errcode = 'P0001'; end if;
  if v_cra_email is not null and (length(v_cra_email) > 254 or v_cra_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then raise exception 'bad_email' using errcode = 'P0001'; end if;

  if p_visit is null then
    select * into w from site360_staff_site(p_study, true);
    insert into monitoring_visits (org_id, site_id, study_id, visit_type, scheduled_date, cra_name, cra_email, notes, status,
      created_at, updated_at, created_by, created_by_email, updated_by, updated_by_email)
    values (w.org_id, w.site_id, p_study, p_type, p_date, nullif(trim(coalesce(p_cra_name, '')), ''), v_cra_email,
      nullif(trim(coalesce(p_notes, '')), ''), 'Scheduled', now(), now(), auth.uid(), v_email, auth.uid(), v_email)
    returning * into v;
    perform site360_log(v.org_id, v.site_id, v.study_id, 'monitoring_visit', v.id, 'Monitoring visit scheduled', null, site360_mv_summary(v), null);
    return v;
  end if;

  old_v := site360_mv_row(p_visit);
  if old_v.study_id <> p_study then raise exception 'not_found' using errcode = 'P0002'; end if;
  if old_v.status not in ('Scheduled', 'Confirmed') then raise exception 'visit_locked' using errcode = 'P0001'; end if;
  if p_row_version is null or old_v.row_version <> p_row_version then raise exception 'stale_record' using errcode = 'P0001'; end if;
  if old_v.scheduled_date is distinct from p_date and length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required' using errcode = 'P0001'; end if;
  update monitoring_visits set visit_type = p_type, scheduled_date = p_date, cra_name = nullif(trim(coalesce(p_cra_name, '')), ''),
    cra_email = v_cra_email, notes = nullif(trim(coalesce(p_notes, '')), ''), row_version = row_version + 1,
    updated_at = now(), updated_by = auth.uid(), updated_by_email = v_email
   where id = old_v.id returning * into v;
  perform site360_log(v.org_id, v.site_id, v.study_id, 'monitoring_visit', v.id,
    case when old_v.scheduled_date is distinct from v.scheduled_date then 'Monitoring visit rescheduled' else 'Monitoring visit edited' end,
    site360_mv_summary(old_v), site360_mv_summary(v), nullif(trim(coalesce(p_reason, '')), ''));
  return v;
end $$;

-- Confirm, complete (actual date + findings), finalise the report (letter date), or cancel (reason).
create or replace function public.site360_mv_set_status(p_visit uuid, p_status text, p_date date, p_text text, p_row_version integer)
returns public.monitoring_visits
language plpgsql security definer set search_path = public as $$
declare
  v monitoring_visits; old_v monitoring_visits;
  v_text text := nullif(trim(coalesce(p_text, '')), '');
  v_email text := coalesce(auth.jwt() ->> 'email', 'system');
  v_new text;
begin
  old_v := site360_mv_row(p_visit);
  if p_row_version is null or old_v.row_version <> p_row_version then raise exception 'stale_record' using errcode = 'P0001'; end if;
  if not ((p_status = 'Confirmed' and old_v.status = 'Scheduled')
       or (p_status = 'Completed' and old_v.status in ('Scheduled', 'Confirmed'))
       or (p_status = 'Report Finalized' and old_v.status = 'Completed')
       or (p_status = 'Cancelled' and old_v.status in ('Scheduled', 'Confirmed'))) then
    raise exception 'bad_status' using errcode = 'P0001';
  end if;
  if length(coalesce(v_text, '')) > 8000 then raise exception 'too_long' using errcode = 'P0001'; end if;
  if p_status = 'Completed' then
    if p_date is null or p_date > current_date or p_date < date '2000-01-01' then raise exception 'bad_actual_date' using errcode = 'P0001'; end if;
    if v_text is null or length(v_text) < 3 then raise exception 'findings_required' using errcode = 'P0001'; end if;
  elsif p_status = 'Report Finalized' then
    if p_date is null or p_date > current_date or p_date < old_v.actual_date then raise exception 'bad_letter_date' using errcode = 'P0001'; end if;
  elsif p_status = 'Cancelled' then
    if v_text is null or length(v_text) < 3 then raise exception 'reason_required' using errcode = 'P0001'; end if;
  end if;

  update monitoring_visits set status = p_status, row_version = row_version + 1, updated_at = now(), updated_by = auth.uid(), updated_by_email = v_email,
    actual_date = case when p_status = 'Completed' then p_date else actual_date end,
    findings = case when p_status = 'Completed' then v_text else findings end,
    completed_at = case when p_status = 'Completed' then now() else completed_at end,
    completed_by_email = case when p_status = 'Completed' then v_email else completed_by_email end,
    letter_received_on = case when p_status = 'Report Finalized' then p_date else letter_received_on end,
    notes = case when p_status = 'Report Finalized' and v_text is not null then concat_ws(E'\n', notes, 'Report: ' || v_text) else notes end,
    cancelled_at = case when p_status = 'Cancelled' then now() else cancelled_at end,
    cancelled_by = case when p_status = 'Cancelled' then auth.uid() else cancelled_by end,
    cancel_reason = case when p_status = 'Cancelled' then v_text else cancel_reason end
   where id = old_v.id returning * into v;
  v_new := case p_status
    when 'Completed' then format('Completed on %s. Findings: %s', v.actual_date, v.findings)
    when 'Report Finalized' then format('Follow-up letter received %s', v.letter_received_on)
    else p_status end;
  perform site360_log(v.org_id, v.site_id, v.study_id, 'monitoring_visit', v.id,
    case p_status when 'Confirmed' then 'Monitoring visit confirmed' when 'Completed' then 'Monitoring visit completed'
      when 'Report Finalized' then 'Monitoring report finalised' else 'Monitoring visit cancelled' end,
    old_v.status, v_new, case when p_status = 'Cancelled' then v_text when p_status = 'Report Finalized' then v_text end);
  return v;
end $$;

-- Internal: the action item, locked, checked against the caller's site (write role).
create or replace function public.site360_mai_row(p_item uuid) returns public.monitoring_action_items
language plpgsql security definer set search_path = public as $$
declare i monitoring_action_items; w record;
begin
  select * into i from monitoring_action_items where id = p_item for update;
  if i.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into w from site360_staff_site(i.study_id, true);
  if w.site_id is distinct from i.site_id then raise exception 'not_found' using errcode = 'P0002'; end if;
  return i;
end $$;
revoke execute on function public.site360_mai_row(uuid) from public, anon, authenticated;

-- Add an item to a visit (p_item null) or change an open one (reason).
create or replace function public.site360_mai_save(p_item uuid, p_visit uuid, p_description text, p_priority text, p_due date,
  p_assignee uuid, p_row_version integer, p_reason text) returns public.monitoring_action_items
language plpgsql security definer set search_path = public as $$
declare
  v monitoring_visits; i monitoring_action_items; old_i monitoring_action_items;
  v_desc text := trim(coalesce(p_description, ''));
  v_name text;
  v_email text := coalesce(auth.jwt() ->> 'email', 'system');
begin
  if p_item is null then
    v := site360_mv_row(p_visit);
    if v.status = 'Cancelled' then raise exception 'visit_cancelled' using errcode = 'P0001'; end if;
  else
    old_i := site360_mai_row(p_item);
    if old_i.status <> 'Open' then raise exception 'item_closed' using errcode = 'P0001'; end if;
    if p_row_version is null or old_i.row_version <> p_row_version then raise exception 'stale_record' using errcode = 'P0001'; end if;
    if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required' using errcode = 'P0001'; end if;
    select * into v from monitoring_visits where id = old_i.visit_id;
  end if;
  if length(v_desc) < 3 or length(v_desc) > 2000 then raise exception 'item_description_required' using errcode = 'P0001'; end if;
  if p_priority is null or p_priority not in ('High', 'Medium', 'Low') then raise exception 'bad_priority' using errcode = 'P0001'; end if;
  if p_due is not null and (p_due < date '2000-01-01' or p_due > current_date + 1095) then raise exception 'bad_due_date' using errcode = 'P0001'; end if;
  if p_assignee is not null then v_name := site360_task_assignee(v.org_id, v.study_id, p_assignee); end if;

  if p_item is null then
    insert into monitoring_action_items (visit_id, site_id, org_id, study_id, description, priority, due_date, assigned_to, assigned_to_name,
      status, created_at, created_by, created_by_email)
    values (v.id, v.site_id, v.org_id, v.study_id, v_desc, p_priority, p_due, p_assignee, v_name, 'Open', now(), auth.uid(), v_email)
    returning * into i;
    perform site360_log(i.org_id, i.site_id, i.study_id, 'monitoring_action_item', i.id, 'Monitoring action item added', null,
      concat_ws(' · ', v.visit_type || ' ' || coalesce(to_char(v.scheduled_date, 'YYYY-MM-DD'), ''), i.description, i.priority,
        'Due ' || coalesce(to_char(i.due_date, 'YYYY-MM-DD'), '-'), 'Owner ' || coalesce(i.assigned_to_name, '-')), null);
    return i;
  end if;
  update monitoring_action_items set description = v_desc, priority = p_priority, due_date = p_due, assigned_to = p_assignee,
    assigned_to_name = v_name, row_version = row_version + 1, updated_at = now(), updated_by_email = v_email
   where id = old_i.id returning * into i;
  perform site360_log(i.org_id, i.site_id, i.study_id, 'monitoring_action_item', i.id, 'Monitoring action item edited',
    concat_ws(' · ', old_i.description, old_i.priority, 'Due ' || coalesce(to_char(old_i.due_date, 'YYYY-MM-DD'), '-'), 'Owner ' || coalesce(old_i.assigned_to_name, '-')),
    concat_ws(' · ', i.description, i.priority, 'Due ' || coalesce(to_char(i.due_date, 'YYYY-MM-DD'), '-'), 'Owner ' || coalesce(i.assigned_to_name, '-')), p_reason);
  return i;
end $$;

-- Close (resolution) or reopen (reason).
create or replace function public.site360_mai_set_status(p_item uuid, p_status text, p_text text, p_row_version integer)
returns public.monitoring_action_items
language plpgsql security definer set search_path = public as $$
declare i monitoring_action_items; old_i monitoring_action_items; v_text text := nullif(trim(coalesce(p_text, '')), '');
  v_email text := coalesce(auth.jwt() ->> 'email', 'system');
begin
  old_i := site360_mai_row(p_item);
  if p_row_version is null or old_i.row_version <> p_row_version then raise exception 'stale_record' using errcode = 'P0001'; end if;
  if not ((old_i.status = 'Open' and p_status = 'Closed') or (old_i.status = 'Closed' and p_status = 'Open')) then raise exception 'bad_status' using errcode = 'P0001'; end if;
  if v_text is null or length(v_text) < 3 then
    if p_status = 'Closed' then raise exception 'resolution_required' using errcode = 'P0001'; end if;
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  if length(v_text) > 2000 then raise exception 'too_long' using errcode = 'P0001'; end if;
  update monitoring_action_items set status = p_status, row_version = row_version + 1, updated_at = now(), updated_by_email = v_email,
    resolution = case when p_status = 'Closed' then v_text end,
    resolved_at = case when p_status = 'Closed' then now() end,
    resolved_by = case when p_status = 'Closed' then auth.uid() end,
    resolved_by_email = case when p_status = 'Closed' then v_email end
   where id = old_i.id returning * into i;
  perform site360_log(i.org_id, i.site_id, i.study_id, 'monitoring_action_item', i.id,
    case when p_status = 'Closed' then 'Monitoring action item closed' else 'Monitoring action item reopened' end,
    old_i.status, case when p_status = 'Closed' then 'Closed: ' || v_text else 'Open' end, case when p_status = 'Open' then v_text end);
  return i;
end $$;

revoke execute on function public.site360_mv_save(uuid, uuid, text, date, text, text, text, integer, text) from public, anon;
revoke execute on function public.site360_mv_set_status(uuid, text, date, text, integer) from public, anon;
revoke execute on function public.site360_mai_save(uuid, uuid, text, text, date, uuid, integer, text) from public, anon;
revoke execute on function public.site360_mai_set_status(uuid, text, text, integer) from public, anon;
grant execute on function public.site360_mv_save(uuid, uuid, text, date, text, text, text, integer, text) to authenticated;
grant execute on function public.site360_mv_set_status(uuid, text, date, text, integer) to authenticated;
grant execute on function public.site360_mai_save(uuid, uuid, text, text, date, uuid, integer, text) to authenticated;
grant execute on function public.site360_mai_set_status(uuid, text, text, integer) to authenticated;
