-- Part 69d (docs/part69-plan.md): assign tasks to members of the study team (R-01).
-- D230 Tasks are written only through the functions below (the API calls them); the browser can read but no longer
--      insert, update or delete site_tasks. A task is never deleted: it is Completed or Cancelled (with a reason).
-- D231 The assignee must be an active member of this study's team at the caller's site (study_members, not ended or
--      expired, and an active user of the site's organisation). The name shown is taken from the user's account,
--      never typed. A task may point at a participant and one of their visit occurrences (C2.d1 etc.).
-- D232 Every create, change, completion, reopening and cancellation is in site360_audit_trail (old and new values,
--      reason, person, server time). The Fix 22 stamp trigger still sets created_by, created_at and completed_at.
-- Old policies, to restore on rollback:
--   "org isolation"        ALL using (org_id = (select org_id from user_roles where user_id = auth.uid() and is_active limit 1))
--   "site360 study access" ALL using / with check (site360_can_access_study(org_id, study_id))
-- PROD had no site_tasks rows on 2026-12-06, so there is nothing to backfill.

alter table public.site_tasks
  add column if not exists participant_id uuid references public.participants(id),
  add column if not exists occurrence_key text,
  add column if not exists row_version integer not null default 1,
  add column if not exists created_by_email text,
  add column if not exists updated_at timestamptz,
  add column if not exists updated_by uuid,
  add column if not exists updated_by_email text,
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancelled_by uuid,
  add column if not exists cancel_reason text;

drop policy if exists "org isolation" on public.site_tasks;
drop policy if exists "site360 study access" on public.site_tasks;
drop policy if exists "site360 tasks read" on public.site_tasks;
create policy "site360 tasks read" on public.site_tasks for select using (org_id = current_org_id());
revoke insert, update, delete, truncate on public.site_tasks from public, anon, authenticated;
create index if not exists site_tasks_study_site_idx on public.site_tasks (study_id, site_id, status);
create index if not exists site_tasks_assignee_idx on public.site_tasks (assigned_to) where status = 'Open';

-- Internal: a task the caller may change (their organisation's site for the task's study, a write role).
create or replace function public.site360_task_row(p_task uuid) returns public.site_tasks
language plpgsql security definer set search_path = public as $$
declare t site_tasks; w record;
begin
  -- Locked until the caller's transaction ends, so two saves at once can't both pass the row_version check.
  select * into t from site_tasks where id = p_task for update;
  if t.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into w from site360_staff_site(t.study_id, true);
  if w.org_id <> t.org_id or w.site_id <> t.site_id then raise exception 'not_found' using errcode = 'P0002'; end if;
  return t;
end $$;
revoke execute on function public.site360_task_row(uuid) from public, anon, authenticated;

-- Internal: the assignee's name if they are on the study team at this site, else an error.
create or replace function public.site360_task_assignee(p_org uuid, p_study uuid, p_user uuid) returns text
language plpgsql security definer stable set search_path = public as $$
declare v_name text;
begin
  select coalesce(nullif(trim(ur.full_name), ''), ur.email) into v_name from user_roles ur
   where ur.org_id = p_org and ur.user_id = p_user and coalesce(ur.is_active, true) limit 1;
  if not found then raise exception 'staff_not_at_site' using errcode = 'P0001'; end if;
  if not exists (select 1 from study_members sm where sm.study_id = p_study::text and sm.user_id = p_user::text
                   and sm.org_id = p_org::text and coalesce(sm.is_active, true) and sm.deactivated_at is null
                   and (sm.expires_at is null or sm.expires_at > now())) then
    raise exception 'staff_not_on_team' using errcode = 'P0001';
  end if;
  return v_name;
end $$;
revoke execute on function public.site360_task_assignee(uuid, uuid, uuid) from public, anon, authenticated;

-- Create (p_task null) or change an open task.
create or replace function public.site360_task_save(p_task uuid, p_study uuid, p_title text, p_description text,
  p_priority text, p_due date, p_assignee uuid, p_participant uuid, p_occurrence text, p_linked_panel text,
  p_row_version integer, p_reason text) returns public.site_tasks
language plpgsql security definer set search_path = public as $$
declare
  w record; v_site uuid; v_org uuid;
  t site_tasks; old_t site_tasks;
  v_title text := trim(coalesce(p_title, ''));
  v_name text;
begin
  if p_task is null then
    select * into w from site360_staff_site(p_study, true);
    v_site := w.site_id; v_org := w.org_id;
  else
    old_t := site360_task_row(p_task);
    v_site := old_t.site_id; v_org := old_t.org_id;
    if old_t.study_id <> p_study then raise exception 'not_found' using errcode = 'P0002'; end if;
    if old_t.status <> 'Open' then raise exception 'task_closed' using errcode = 'P0001'; end if;
    if p_row_version is null or p_row_version <> old_t.row_version then raise exception 'stale_record' using errcode = 'P0001'; end if;
  end if;
  if length(v_title) < 3 or length(v_title) > 200 then raise exception 'task_title_required' using errcode = 'P0001'; end if;
  if length(coalesce(p_description, '')) > 2000 or length(coalesce(p_reason, '')) > 1000 then raise exception 'too_long' using errcode = 'P0001'; end if;
  if p_priority is null or p_priority not in ('High', 'Medium', 'Low') then raise exception 'bad_priority' using errcode = 'P0001'; end if;
  if p_due is not null and (p_due < date '2000-01-01' or p_due > current_date + 3650) then raise exception 'bad_due_date' using errcode = 'P0001'; end if;
  if p_linked_panel is not null and length(p_linked_panel) > 60 then raise exception 'too_long' using errcode = 'P0001'; end if;
  if p_assignee is not null then v_name := site360_task_assignee(v_org, p_study, p_assignee); end if;
  if p_participant is not null and not exists (select 1 from participants where id = p_participant and study_id = p_study and site_id = v_site) then
    raise exception 'participant_not_in_study' using errcode = 'P0001';
  end if;
  if p_occurrence is not null and (p_participant is null or p_occurrence !~ '^[A-Za-z0-9._-]{1,100}$') then
    raise exception 'participant_required' using errcode = 'P0001';
  end if;

  if p_task is null then
    insert into site_tasks (org_id, site_id, study_id, title, description, priority, due_date, assigned_to, assigned_to_name,
      status, linked_panel, participant_id, occurrence_key, created_by_email, row_version)
    values (v_org, v_site, p_study, v_title, nullif(trim(coalesce(p_description, '')), ''), p_priority, p_due, p_assignee, v_name,
      'Open', nullif(trim(coalesce(p_linked_panel, '')), ''), p_participant, p_occurrence, auth.jwt() ->> 'email', 1)
    returning * into t;
    perform site360_log(v_org, v_site, p_study, 'site_task', t.id, 'Task created', null,
      jsonb_build_object('title', t.title, 'description', t.description, 'priority', t.priority, 'due_date', t.due_date, 'assigned_to', t.assigned_to_name,
        'participant_id', t.participant_id, 'occurrence', t.occurrence_key, 'linked_panel', t.linked_panel)::text, null);
  else
    update site_tasks set title = v_title, description = nullif(trim(coalesce(p_description, '')), ''), priority = p_priority,
      due_date = p_due, assigned_to = p_assignee, assigned_to_name = v_name, linked_panel = nullif(trim(coalesce(p_linked_panel, '')), ''),
      participant_id = p_participant, occurrence_key = p_occurrence, row_version = old_t.row_version + 1,
      updated_at = now(), updated_by = auth.uid(), updated_by_email = auth.jwt() ->> 'email'
     where id = p_task returning * into t;
    perform site360_log(v_org, v_site, p_study, 'site_task', t.id,
      case when old_t.assigned_to is distinct from t.assigned_to then 'Task reassigned' else 'Task edited' end,
      jsonb_build_object('title', old_t.title, 'description', old_t.description, 'priority', old_t.priority, 'due_date', old_t.due_date,
        'assigned_to', old_t.assigned_to_name, 'participant_id', old_t.participant_id, 'occurrence', old_t.occurrence_key, 'linked_panel', old_t.linked_panel)::text,
      jsonb_build_object('title', t.title, 'description', t.description, 'priority', t.priority, 'due_date', t.due_date,
        'assigned_to', t.assigned_to_name, 'participant_id', t.participant_id, 'occurrence', t.occurrence_key, 'linked_panel', t.linked_panel)::text, p_reason);
  end if;
  return t;
end $$;

-- Complete, reopen or cancel. Cancelling needs a reason; nothing is deleted.
create or replace function public.site360_task_set_status(p_task uuid, p_status text, p_reason text, p_row_version integer)
returns public.site_tasks
language plpgsql security definer set search_path = public as $$
declare t site_tasks; old_t site_tasks; v_reason text := trim(coalesce(p_reason, ''));
begin
  old_t := site360_task_row(p_task);
  if p_row_version is null or p_row_version <> old_t.row_version then raise exception 'stale_record' using errcode = 'P0001'; end if;
  if p_status is null or p_status not in ('Open', 'Completed', 'Cancelled') or p_status = old_t.status then
    raise exception 'bad_status' using errcode = 'P0001';
  end if;
  if old_t.status = 'Cancelled' then raise exception 'task_closed' using errcode = 'P0001'; end if;
  if p_status = 'Cancelled' and length(v_reason) < 3 then raise exception 'reason_required' using errcode = 'P0001'; end if;
  if length(v_reason) > 1000 then raise exception 'too_long' using errcode = 'P0001'; end if;
  update site_tasks set status = p_status, row_version = old_t.row_version + 1, updated_at = now(), updated_by = auth.uid(),
    updated_by_email = auth.jwt() ->> 'email',
    cancelled_at = case when p_status = 'Cancelled' then now() else null end,
    cancelled_by = case when p_status = 'Cancelled' then auth.uid() else null end,
    cancel_reason = case when p_status = 'Cancelled' then v_reason else null end
   where id = p_task returning * into t;
  perform site360_log(t.org_id, t.site_id, t.study_id, 'site_task', t.id,
    case p_status when 'Completed' then 'Task completed' when 'Cancelled' then 'Task cancelled' else 'Task reopened' end,
    old_t.status, t.status, nullif(v_reason, ''));
  return t;
end $$;

revoke execute on function public.site360_task_save(uuid, uuid, text, text, text, date, uuid, uuid, text, text, integer, text) from public, anon;
revoke execute on function public.site360_task_set_status(uuid, text, text, integer) from public, anon;
grant execute on function public.site360_task_save(uuid, uuid, text, text, text, date, uuid, uuid, text, text, integer, text) to authenticated;
grant execute on function public.site360_task_set_status(uuid, text, text, integer) to authenticated;
