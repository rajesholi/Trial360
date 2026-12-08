-- Part 26 — access fixes from the traceability review (AZB-09, AZB-11, CCP-06), Collaboration step (WFL-02),
-- organisation document types (RM-07) and the ingestion API (MIG-10). Plan: docs/part26-plan.md (D89–D95).

------------------------------------------------------------------------------
-- 0. "For this user" variants of the visibility rules (used to check an assignee, not only the caller)
------------------------------------------------------------------------------
create or replace function document_zone_level_for(p_user uuid, p_org uuid, p_study text, p_artifact text) returns text
language plpgsql stable security definer set search_path = public as $$
declare
  v_study uuid;
  v_level text;
begin
  if p_user is null then return 'unblinded_contribute'; end if;
  select id into v_study from studies where study_id = p_study and org_id = p_org;
  if v_study is null or not exists (select 1 from study_zone_permissions where study_id = v_study and status = 'active') then
    return 'contribute';
  end if;
  select level into v_level from study_zone_permissions
   where study_id = v_study and user_id = p_user and status = 'active' and zone_num = split_part(coalesce(p_artifact, ''), '.', 1);
  return coalesce(v_level, 'none');
end;
$$;
create or replace function document_zone_level(p_org uuid, p_study text, p_artifact text) returns text
language sql stable security definer set search_path = public as $$
  select document_zone_level_for(auth.uid(), p_org, p_study, p_artifact);
$$;

create or replace function study_site_scope_for(p_user uuid, p_org uuid, p_study text) returns uuid[]
language plpgsql stable security definer set search_path = public as $$
declare
  v_role text;
  v_sites uuid[];
begin
  if p_user is null then return null; end if;
  select role into v_role from user_roles where user_id = p_user and org_id = p_org and is_active limit 1;
  if v_role is null or v_role in ('System Administrator', 'Sponsor Admin', 'TMF Lead', 'Super User') then return null; end if;
  if exists (select 1 from study_access_grants g where g.user_id = p_user and g.org_id = p_org and g.study_id = p_study and g.is_active) then
    return null;
  end if;
  -- One unrestricted membership row wins; no restricted row means no restriction.
  if exists (select 1 from study_members m where m.user_id::text = p_user::text and m.org_id::text = p_org::text and m.study_id::text = p_study
               and coalesce(m.is_active, true) and (m.expires_at is null or m.expires_at > now()) and m.site_ids is null)
     or not exists (select 1 from study_members m where m.user_id::text = p_user::text and m.org_id::text = p_org::text and m.study_id::text = p_study
               and coalesce(m.is_active, true) and (m.expires_at is null or m.expires_at > now()) and m.site_ids is not null) then
    return null;
  end if;
  select coalesce(array_agg(distinct x), '{}') into v_sites
  from study_members m, unnest(m.site_ids) x
  where m.user_id::text = p_user::text and m.org_id::text = p_org::text and m.study_id::text = p_study
    and coalesce(m.is_active, true) and (m.expires_at is null or m.expires_at > now());
  return v_sites;
end;
$$;
create or replace function study_site_scope(p_org uuid, p_study text) returns uuid[]
language sql stable security definer set search_path = public as $$
  select study_site_scope_for(auth.uid(), p_org, p_study);
$$;

create or replace function site_scope_ok_for(p_user uuid, p_org uuid, p_study text, p_country uuid, p_site uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  v_sites uuid[] := study_site_scope_for(p_user, p_org, p_study);
begin
  if v_sites is null then return true; end if;
  if p_site is not null then return p_site = any(v_sites); end if;
  if p_country is not null then return exists (select 1 from study_sites ss where ss.id = any(v_sites) and ss.study_country_id = p_country); end if;
  return true;
end;
$$;
create or replace function site_scope_ok(p_org uuid, p_study text, p_country uuid, p_site uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select site_scope_ok_for(auth.uid(), p_org, p_study, p_country, p_site);
$$;

-- The documents read policy, for any user: study access, zone permission and blinding, sites.
create or replace function document_visible_to(p_user uuid, p_document uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from documents d
    where d.id = p_document
      and can_access_study(p_user, d.study_id, d.org_id)
      and case document_zone_level_for(p_user, d.org_id, d.study_id, d.artifact_num)
            when 'unblinded_contribute' then true when 'none' then false else not coalesce(d.blinded, false) end
      and site_scope_ok_for(p_user, d.org_id, d.study_id, d.study_country_id, d.study_site_id));
$$;
revoke all on function document_zone_level_for(uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function study_site_scope_for(uuid, uuid, text) from public, anon, authenticated;
revoke all on function site_scope_ok_for(uuid, uuid, text, uuid, uuid) from public, anon, authenticated;
revoke all on function document_visible_to(uuid, uuid) from public, anon, authenticated;

------------------------------------------------------------------------------
-- 1. Duplicate warnings never identify a hidden record (D89, AZB-09)
------------------------------------------------------------------------------
create or replace function intake_items_duplicates() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_filing boolean := tg_op = 'UPDATE' and new.status = 'filed' and old.status is distinct from 'filed';
  m record;
  v_hidden boolean;
begin
  if tg_op = 'UPDATE' and not v_filing then
    if auth.uid() is not null and (new.duplicate_status, new.duplicate_of, new.duplicate_reason)
        is distinct from (old.duplicate_status, old.duplicate_of, old.duplicate_reason) then
      raise exception 'Only the server can record duplicate checks';
    end if;
    return new;
  end if;

  -- On receipt, and again at filing (excluding the document being created from this item).
  select * into m from intake_duplicate_match(new.study_id, new.file_hash, new.file_name,
                                              case when v_filing then new.filed_document_id end);
  -- A match the person cannot read is never named: a same-file match only says the file cannot be accepted,
  -- a same-name match is not reported.
  v_hidden := auth.uid() is not null and m.document_id is not null and not document_visible_to(auth.uid(), m.document_id);
  if v_hidden then
    if exists (select 1 from documents d where d.id = m.document_id and d.file_hash = new.file_hash) then
      m.status := 'blocked';
      m.reason := 'This file cannot be accepted: the same file is already in the TMF';
    else
      m.status := 'none';
      m.reason := null;
    end if;
    m.document_id := null;
  end if;
  if v_filing and m.status = 'blocked' then
    raise exception '% — it cannot be filed again. Reject this intake item.', m.reason;
  end if;
  new.duplicate_status := coalesce(m.status, 'none');
  new.duplicate_of := m.document_id;
  new.duplicate_reason := m.reason;
  return new;
end;
$$;

------------------------------------------------------------------------------
-- 2. Tasks respect the document's visibility (D90, AZB-11)
------------------------------------------------------------------------------
drop policy if exists "study members read tasks" on document_tasks;
create policy "study members read tasks" on document_tasks for select using (
  (org_id in (select user_roles.org_id from user_roles where user_roles.user_id = auth.uid() and user_roles.is_active))
  and can_access_study_id(study_id) and exists (select 1 from documents d where d.id = document_tasks.document_id));

------------------------------------------------------------------------------
-- 3. Collaboration step (D92, WFL-02)
------------------------------------------------------------------------------
alter table file_plan_steps drop constraint if exists file_plan_steps_step_type_check;
alter table file_plan_steps add constraint file_plan_steps_step_type_check check (step_type in ('collaboration', 'inbound_qc', 'post_approval_qc'));
alter table document_tasks drop constraint if exists document_tasks_task_type_check;
alter table document_tasks add constraint document_tasks_task_type_check check (task_type in ('collaboration', 'inbound_qc', 'post_approval_qc'));
alter table document_tasks drop constraint if exists document_tasks_outcome_check;
alter table document_tasks add constraint document_tasks_outcome_check check (outcome in ('accept', 'reject', 'done'));

-- Who may work a task: collaboration needs a contributor, QC an approver; both must be able to see the document.
create or replace function can_work_task(t document_tasks) returns boolean
language sql stable security definer set search_path = public as $$
  select case when t.task_type = 'collaboration' then has_org_permission(t.org_id, 'upload_document')
              else has_org_permission(t.org_id, 'approve_document') end
     and (t.assignee_user is null or t.assignee_user = auth.uid())
     and (t.assignee_role is null or exists (
           select 1 from user_roles where user_id = auth.uid() and org_id = t.org_id and is_active and role = t.assignee_role))
     and document_visible_to(auth.uid(), t.document_id)
$$;

create or replace function set_file_plan(p_artifact text, p_steps jsonb, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := current_org_id();
  v_step jsonb;
  v_pos integer := 0;
  v_seen_qc boolean := false;
  v_type text;
begin
  if not has_org_permission(v_org, 'run_quality_checks') then
    raise exception 'Your role does not allow changing the File Plan' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Give a reason for the change'; end if;
  if jsonb_typeof(p_steps) <> 'array' or jsonb_array_length(p_steps) > 10 then
    raise exception 'A File Plan has at most 10 steps';
  end if;
  if jsonb_array_length(p_steps) > 0 and not exists (select 1 from jsonb_array_elements(p_steps) s where s ->> 'step_type' in ('inbound_qc', 'post_approval_qc')) then
    raise exception 'A File Plan needs at least one QC step';
  end if;
  update file_plan_steps set is_active = false, change_reason = trim(p_reason)
    where org_id = v_org and artifact_num is not distinct from nullif(trim(p_artifact), '') and is_active;
  for v_step in select * from jsonb_array_elements(p_steps) loop
    v_pos := v_pos + 1;
    v_type := v_step ->> 'step_type';
    if v_type = 'collaboration' then
      if v_seen_qc then raise exception 'Collaboration steps come before the QC steps'; end if;
      if v_step ->> 'assignee_role' is not null and not exists (
           select 1 from role_permissions where role = v_step ->> 'assignee_role' and permission = 'upload_document') then
        raise exception 'Role % cannot contribute documents', v_step ->> 'assignee_role';
      end if;
    else
      v_seen_qc := true;
      if v_step ->> 'assignee_role' is not null and not exists (
           select 1 from role_permissions where role = v_step ->> 'assignee_role' and permission = 'approve_document') then
        raise exception 'Role % cannot approve documents', v_step ->> 'assignee_role';
      end if;
    end if;
    insert into file_plan_steps (org_id, artifact_num, position, step_type, assignee_role, duration_days, change_reason)
    values (v_org, nullif(trim(p_artifact), ''), v_pos, v_type, v_step ->> 'assignee_role',
            coalesce((v_step ->> 'duration_days')::integer, 5), trim(p_reason));
  end loop;
end;
$$;

create or replace function complete_qc_task(p_task uuid, p_outcome text, p_reason_codes text[], p_comment text, p_reauth uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  t document_tasks;
  d documents;
  v_study uuid;
  v_signer user_roles;
  v_email text;
  v_control text;
  v_meaning text;
  v_version document_file_versions;
  v_sig uuid;
  v_next uuid;
  v_labels text;
  v_bad text[];
  v_comment text := nullif(trim(coalesce(p_comment, '')), '');
  v_name text;
begin
  select * into t from document_tasks where id = p_task for update;
  if not found then raise exception 'Not found' using errcode = '42501'; end if;
  select * into d from documents where id = t.document_id for update;
  v_study := workflow_study(d);
  if t.task_type = 'collaboration' then
    raise exception 'This is a collaboration task: mark it done instead';
  end if;
  if t.status <> 'open' then
    raise exception 'This task is already %', t.status;
  end if;
  if not can_work_task(t) then
    raise exception 'This task is assigned to someone else' using errcode = '42501';
  end if;
  if p_outcome not in ('accept', 'reject') then
    raise exception 'Choose Accept or Reject';
  end if;
  if p_outcome = 'reject' then
    if not has_org_permission(t.org_id, 'reject_document') then
      raise exception 'Your role does not allow rejecting documents' using errcode = '42501';
    end if;
    if coalesce(cardinality(p_reason_codes), 0) = 0 or v_comment is null then
      raise exception 'A rejection needs at least one reason and a comment';
    end if;
    select array_agg(c) into v_bad from unnest(p_reason_codes) c
      where not exists (select 1 from qc_reasons r where r.org_id = t.org_id and r.code = c and r.is_active);
    if v_bad is not null then
      raise exception 'Unknown QC reason: %', array_to_string(v_bad, ', ');
    end if;
  end if;

  -- The reviewed file must still be the document's current file.
  select * into v_version from document_file_versions where document_id = d.id order by version_no desc limit 1;
  if t.file_version_id is distinct from v_version.id then
    raise exception 'The file changed after this task was created; it needs a new QC task';
  end if;

  -- Single-use proof that the API re-checked this user's password in the last two minutes.
  update reauth_proofs set used_at = now()
    where id = p_reauth and user_id = auth.uid() and purpose = 'qc_decision' and used_at is null and expires_at > now();
  if not found then
    raise exception 'Re-enter your password to confirm this decision' using errcode = '42501';
  end if;

  select * into v_signer from user_roles where user_id = auth.uid() and org_id = t.org_id and is_active limit 1;
  v_email := coalesce(jwt_email(), v_signer.email);
  v_name := coalesce(nullif(trim(v_signer.full_name), ''), v_email);
  select coalesce((select qc_control from workflow_settings where org_id = t.org_id), 'attestation') into v_control;
  v_meaning := case when p_outcome = 'accept' then 'Reviewed and accepted' else 'Reviewed and rejected' end;

  insert into signature_events (org_id, kind, action, meaning, signer_id, signer_name, signer_email,
                                document_id, file_version_id, file_hash, task_id)
  values (t.org_id, v_control, t.task_type, v_meaning, auth.uid(), v_name, v_email,
          d.id, v_version.id, v_version.file_hash, t.id)
  returning id into v_sig;

  insert into qc_decisions (org_id, task_id, document_id, outcome, reason_codes, comment, signature_event_id, decided_by)
  values (t.org_id, t.id, d.id, p_outcome, coalesce(p_reason_codes, '{}'), v_comment, v_sig, auth.uid());

  perform set_config('app.qc_workflow', 'on', true);
  update document_tasks set status = 'completed', outcome = p_outcome, completed_by = auth.uid(), completed_at = now(),
    change_reason = v_comment
    where id = t.id;

  if p_outcome = 'accept' then
    v_next := open_qc_task(d, v_study, t.position, t.cycle);
    if v_next is null then
      update documents set status = 'Approved', approved_by = v_email, approved_at = now_iso(), signature_reason = v_meaning
        where id = d.id;
    end if;
  else
    select string_agg(r.label, ', ' order by r.sort_order) into v_labels
      from qc_reasons r where r.org_id = t.org_id and r.code = any (p_reason_codes);
    update documents set status = 'Draft', rejection_reason = v_labels || ' — ' || v_comment,
      rejected_by = v_email, rejected_at = now_iso()
      where id = d.id;
  end if;
  perform set_config('app.qc_workflow', 'off', true);

  -- The signature in the hash-chained audit trail (SIG-02 manifestation: name, time, meaning).
  insert into audit_trail (user_id, org_id, action, document_id, study_id, field_changed, old_value, new_value, signature_reason, document_name)
  values (auth.uid(), t.org_id,
          case when p_outcome = 'accept' then 'QC accepted' else 'QC rejected' end || ' (' || v_control || ')',
          d.id, d.study_id, 'status', 'Under Review',
          case when p_outcome = 'reject' then 'Draft' when v_next is null then 'Approved' else 'Under Review' end,
          v_meaning || ' by ' || v_name || coalesce(' — ' || v_labels, '') || coalesce(': ' || v_comment, ''),
          coalesce(nullif(trim(d.custom_file_name), ''), d.artifact_name));

  return jsonb_build_object(
    'signature_event_id', v_sig,
    'next_task_id', v_next,
    'document_status', case when p_outcome = 'reject' then 'Draft' when v_next is null then 'Approved' else 'Under Review' end);
end;
$$;

-- Collaboration is not a QC decision: the assignee comments and marks it done; then the next step opens.
create or replace function complete_collaboration_task(p_task uuid, p_comment text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  t document_tasks;
  d documents;
  v_study uuid;
  v_next uuid;
  v_comment text := nullif(trim(coalesce(p_comment, '')), '');
begin
  select * into t from document_tasks where id = p_task for update;
  if not found then raise exception 'Not found' using errcode = '42501'; end if;
  select * into d from documents where id = t.document_id for update;
  v_study := workflow_study(d);
  if t.task_type <> 'collaboration' then raise exception 'This is a QC task: confirm it with a decision'; end if;
  if t.status <> 'open' then raise exception 'This task is already %', t.status; end if;
  if not can_work_task(t) then raise exception 'This task is assigned to someone else' using errcode = '42501'; end if;
  if v_comment is null then raise exception 'Say what was done in the collaboration'; end if;

  perform set_config('app.qc_workflow', 'on', true);
  update document_tasks set status = 'completed', outcome = 'done', completed_by = auth.uid(), completed_at = now(), change_reason = v_comment
    where id = t.id;
  v_next := open_qc_task(d, v_study, t.position, t.cycle);
  perform set_config('app.qc_workflow', 'off', true);
  if v_next is null then raise exception 'The File Plan has no QC step after the collaboration'; end if;

  insert into audit_trail (user_id, org_id, action, document_id, study_id, field_changed, old_value, new_value, document_name)
  values (auth.uid(), t.org_id, 'Collaboration completed', d.id, d.study_id, 'document_tasks:' || t.id, 'open', 'done: ' || v_comment,
          coalesce(nullif(trim(d.custom_file_name), ''), d.artifact_name));
  return jsonb_build_object('next_task_id', v_next, 'document_status', 'Under Review');
end;
$$;
revoke all on function complete_collaboration_task(uuid, text) from public, anon;
grant execute on function complete_collaboration_task(uuid, text) to authenticated;

-- Reassignment: the right permission for the step, and a person must be able to see the document (D90).
create or replace function reassign_qc_task(p_task uuid, p_user uuid, p_role text, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  t document_tasks;
  d documents;
  v_perm text;
begin
  select * into t from document_tasks where id = p_task for update;
  if not found then raise exception 'Not found' using errcode = '42501'; end if;
  select * into d from documents where id = t.document_id;
  perform workflow_study(d);
  if not has_org_permission(t.org_id, 'approve_document') then
    raise exception 'Your role does not allow reassigning QC tasks' using errcode = '42501';
  end if;
  if t.status <> 'open' then raise exception 'This task is already %', t.status; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Give a reason for reassigning'; end if;
  if (p_user is null) = (p_role is null) then raise exception 'Choose either a person or a role'; end if;
  v_perm := case when t.task_type = 'collaboration' then 'upload_document' else 'approve_document' end;
  if p_user is not null and not exists (
       select 1 from user_roles ur join role_permissions rp on rp.role = ur.role and rp.permission = v_perm
       where ur.user_id = p_user and ur.org_id = t.org_id and ur.is_active) then
    raise exception 'That person cannot % documents', case when v_perm = 'upload_document' then 'contribute to' else 'approve' end;
  end if;
  if p_user is not null and not document_visible_to(p_user, d.id) then
    raise exception 'That person cannot see this document (study, site or zone access)';
  end if;
  if p_role is not null and not exists (select 1 from role_permissions where role = p_role and permission = v_perm) then
    raise exception 'That role cannot % documents', case when v_perm = 'upload_document' then 'contribute to' else 'approve' end;
  end if;
  update document_tasks set assignee_user = p_user, assignee_role = p_role, change_reason = trim(p_reason) where id = t.id;
end;
$$;

------------------------------------------------------------------------------
-- 4. A new file clears the certification (D91, CCP-06)
------------------------------------------------------------------------------
create or replace function documents_certified_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' and old.certified_copy and new.file_path is distinct from old.file_path then
    new.certified_copy := false;
    insert into audit_trail (user_id, user_email, org_id, action, document_id, study_id, field_changed, old_value, new_value, document_name)
    values (auth.uid(), coalesce(jwt_email(), 'system'), new.org_id, 'Certification cleared', new.id, new.study_id, 'certified_copy', 'true',
            'false: a new file version needs its own certification', coalesce(nullif(trim(new.custom_file_name), ''), new.artifact_name));
    return new;
  end if;
  if auth.uid() is null or coalesce(current_setting('app.qc_workflow', true), '') = 'on' then return new; end if;
  if (tg_op = 'INSERT' and new.certified_copy) or (tg_op = 'UPDATE' and new.certified_copy is distinct from old.certified_copy) then
    raise exception 'Certify a copy with its electronic signature (Certify as true copy)' using errcode = '42501';
  end if;
  return new;
end;
$$;

------------------------------------------------------------------------------
-- 5. Organisation document types (D93, RM-07)
------------------------------------------------------------------------------
create table if not exists org_document_types (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  name text not null check (length(trim(name)) between 2 and 200),
  artifact_num text not null check (artifact_num ~ '^[0-9]{2}(\.[0-9]{2}){0,2}$'),
  description text check (description is null or length(description) <= 1000),
  status text not null default 'active' check (status in ('active', 'retired')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz,
  updated_by uuid,
  row_version integer not null default 1,
  change_reason text
);
create unique index if not exists org_document_types_name on org_document_types (org_id, lower(trim(name))) where status = 'active';
alter table org_document_types enable row level security;
revoke delete, truncate on org_document_types from anon, authenticated;
revoke all on org_document_types from anon;
drop policy if exists "org types read" on org_document_types;
create policy "org types read" on org_document_types for select to authenticated using (org_id = current_org_id());
drop policy if exists "org types insert" on org_document_types;
create policy "org types insert" on org_document_types for insert to authenticated
  with check (org_id = current_org_id() and user_has_permission('invite_users'));
drop policy if exists "org types update" on org_document_types;
create policy "org types update" on org_document_types for update to authenticated
  using (org_id = current_org_id() and user_has_permission('invite_users')) with check (org_id = current_org_id());
drop trigger if exists org_document_types_before_insert on org_document_types;
create trigger org_document_types_before_insert before insert on org_document_types for each row execute function structure_before_insert();
drop trigger if exists org_document_types_before_update on org_document_types;
create trigger org_document_types_before_update before update on org_document_types for each row execute function structure_before_update();
drop trigger if exists org_document_types_audit on org_document_types;
create trigger org_document_types_audit after insert or update on org_document_types for each row execute function structure_audit();

create or replace function org_document_types_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.artifact_num is distinct from old.artifact_num then
    raise exception 'A document type''s record type cannot be changed; add a new type and retire this one';
  end if;
  return new;
end;
$$;
drop trigger if exists org_document_types_a_guard on org_document_types;
create trigger org_document_types_a_guard before update on org_document_types for each row execute function org_document_types_guard();

alter table intake_items add column if not exists org_document_type_id uuid references org_document_types(id);
alter table documents add column if not exists org_document_type_id uuid references org_document_types(id);

-- Choosing an organisation type sets its record type; choosing another record type drops the organisation type.
create or replace function org_document_type_apply() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_type org_document_types;
begin
  if new.org_document_type_id is not null
     and (tg_op = 'INSERT' or new.org_document_type_id is distinct from old.org_document_type_id) then
    select * into v_type from org_document_types where id = new.org_document_type_id and org_id = new.org_id;
    if not found then raise exception 'Choose a document type of your organisation'; end if;
    if v_type.status <> 'active' and tg_table_name = 'intake_items' then raise exception 'This document type is retired'; end if;
    new.artifact_num := v_type.artifact_num;
  elsif new.org_document_type_id is not null and tg_op = 'UPDATE' and new.artifact_num is distinct from old.artifact_num
        and not exists (select 1 from org_document_types where id = new.org_document_type_id and artifact_num = new.artifact_num) then
    new.org_document_type_id := null;
  end if;
  return new;
end;
$$;
drop trigger if exists intake_items_e_org_type on intake_items;
create trigger intake_items_e_org_type before insert or update on intake_items for each row execute function org_document_type_apply();
drop trigger if exists documents_org_type on documents;
create trigger documents_org_type before insert or update on documents for each row execute function org_document_type_apply();

------------------------------------------------------------------------------
-- 6. Ingestion API keys (D94, MIG-10)
------------------------------------------------------------------------------
create table if not exists api_keys (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  name text not null check (length(trim(name)) between 2 and 100),
  key_prefix text not null check (key_prefix ~ '^t360_[A-Za-z0-9]{6}$'),
  key_hash text not null unique check (key_hash ~ '^[0-9a-f]{64}$'),
  scopes text[] not null default '{intake}' check (scopes <@ array['intake']::text[]),
  last_used_at timestamptz,
  revoked_at timestamptz,
  revoked_by uuid,
  revoke_reason text,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz,
  updated_by uuid,
  row_version integer not null default 1,
  change_reason text,
  check (revoked_at is null or length(trim(coalesce(revoke_reason, ''))) >= 3)
);
alter table api_keys enable row level security;
revoke all on api_keys from anon, authenticated;
-- The hash never leaves the server: users read every column except key_hash.
grant select (id, org_id, name, key_prefix, scopes, last_used_at, revoked_at, revoked_by, revoke_reason, created_at, created_by, updated_at, updated_by, row_version, change_reason)
  on api_keys to authenticated;
grant insert (org_id, name, key_prefix, key_hash, scopes, change_reason) on api_keys to authenticated;
grant update (revoked_at, revoked_by, revoke_reason, change_reason) on api_keys to authenticated;
drop policy if exists "api keys read" on api_keys;
create policy "api keys read" on api_keys for select to authenticated using (org_id = current_org_id() and user_has_permission('manage_roles'));
drop policy if exists "api keys insert" on api_keys;
create policy "api keys insert" on api_keys for insert to authenticated with check (org_id = current_org_id() and user_has_permission('manage_roles'));
drop policy if exists "api keys revoke" on api_keys;
create policy "api keys revoke" on api_keys for update to authenticated
  using (org_id = current_org_id() and user_has_permission('manage_roles')) with check (org_id = current_org_id());
drop trigger if exists api_keys_before_insert on api_keys;
create trigger api_keys_before_insert before insert on api_keys for each row execute function structure_before_insert();
drop trigger if exists api_keys_before_update on api_keys;
create trigger api_keys_before_update before update on api_keys for each row execute function structure_before_update();
drop trigger if exists api_keys_audit on api_keys;
create trigger api_keys_audit after insert or update on api_keys for each row execute function structure_audit();

-- A revoked key stays revoked; revocation is stamped by the server.
create or replace function api_keys_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    if old.revoked_at is not null then raise exception 'This key is already revoked'; end if;
    if new.revoked_at is not null then new.revoked_at := now(); new.revoked_by := auth.uid(); end if;
  end if;
  return new;
end;
$$;
drop trigger if exists api_keys_a_guard on api_keys;
create trigger api_keys_a_guard before update on api_keys for each row execute function api_keys_guard();

alter table intake_items add column if not exists api_key_id uuid references api_keys(id);
alter table intake_items add column if not exists external_id text check (external_id is null or length(external_id) <= 200);
alter table intake_items add column if not exists source_system text check (source_system is null or length(source_system) <= 100);
alter table intake_items drop constraint if exists intake_items_source_check;
alter table intake_items add constraint intake_items_source_check check (source in ('upload', 'email', 'signpost', 'template', 'api'));

------------------------------------------------------------------------------
-- 7. Filing and Pillar 3 carry the organisation type
------------------------------------------------------------------------------
create or replace function file_intake_item(p_item_id uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  r intake_items;
  v_code text;
  v_art tmf_config;
  v_doc uuid;
  v_gaps text[];
begin
  select * into r from intake_items where id = p_item_id for update;
  if not found
     or not exists (select 1 from user_roles where user_id = auth.uid() and org_id = r.org_id and is_active)
     or not can_access_study_id(r.study_id) then
    raise exception 'Not found' using errcode = '42501';
  end if;
  if not has_org_permission(r.org_id, 'upload_document') then
    raise exception 'Your role does not allow filing documents' using errcode = '42501';
  end if;
  if r.status not in ('received', 'indexed') then
    raise exception 'This intake item is already %', r.status;
  end if;
  if r.verification_status <> 'verified' then
    raise exception 'The file has not passed its integrity check';
  end if;

  select study_id into v_code from studies where id = r.study_id;
  select * into v_art from tmf_config
    where study_id = v_code and type = 'artifact' and artifact_num = r.artifact_num and is_enabled
    limit 1;
  if v_art.id is null then
    raise exception 'Choose an enabled TMF artifact for this study before filing';
  end if;

  v_gaps := metadata_gaps(r.org_id, r.artifact_num, jsonb_build_object(
    'title', r.title, 'version', r.version_label, 'effective_date', r.effective_date, 'expiry_date', r.expiry_date, 'owner', r.owner,
    'country', r.study_country_id, 'site', r.study_site_id, 'custom', r.custom_metadata));
  if array_length(v_gaps, 1) > 0 then
    raise exception 'Fill in the required fields for % before filing: %', r.artifact_num, array_to_string(v_gaps, ', ');
  end if;

  insert into documents (
    study_id, user_id, org_id, artifact_num, artifact_name, zone, version, status, owner,
    effective_date, expiry_date, file_path, file_name, file_type, file_size, file_size_bytes, file_hash,
    custom_file_name, comments, study_country_id, study_site_id, custom_metadata,
    author, received_date, received_as_certified_copy, milestone_id, org_document_type_id
  ) values (
    v_code, auth.uid(), r.org_id, v_art.artifact_num, v_art.artifact_name, v_art.zone_num,
    coalesce(r.version_label, ''), 'Draft', coalesce(r.owner, ''),
    coalesce(r.effective_date::text, ''), r.expiry_date::text, r.file_path, r.file_name, r.file_type, r.file_size_bytes,
    r.file_size_bytes, r.file_hash, coalesce(nullif(trim(r.title), ''), r.file_name), coalesce(r.notes, ''),
    r.study_country_id, r.study_site_id, r.custom_metadata,
    nullif(trim(coalesce(r.author, '')), ''), r.received_date, r.received_as_certified_copy, r.milestone_id, r.org_document_type_id
  ) returning id into v_doc;

  perform set_config('app.intake_filing', 'on', true);
  update document_file_versions
    set verification_status = 'verified', verified_hash = r.file_hash, verified_at = now()
    where document_id = v_doc and file_hash = r.file_hash;
  update intake_items set status = 'filed', filed_document_id = v_doc where id = r.id;
  perform set_config('app.intake_filing', 'off', true);

  insert into audit_trail (user_id, org_id, action, document_id, study_id, field_changed, old_value, new_value, document_name)
  values (auth.uid(), r.org_id, 'Document filed from intake', v_doc, v_code, 'status', 'Intake', 'Draft',
          coalesce(nullif(trim(r.title), ''), r.file_name));
  return v_doc;
end;
$$;


create or replace function documents_post_filing_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.uid() is null or coalesce(current_setting('app.post_filing', true), '') = 'on' then
    return new;
  end if;
  if new.deleted_at is distinct from old.deleted_at then
    raise exception 'Use Delete (with a reason code) or Restore from the Recycle Bin' using errcode = '42501';
  end if;
  if old.status in ('Approved', 'Under Review') and new.artifact_num is distinct from old.artifact_num then
    raise exception 'Use Reclassify to change the artifact of a document in QC or Final' using errcode = '42501';
  end if;
  if old.status = 'Approved' and new.status = 'Approved'
     and (new.artifact_num, new.custom_file_name, new.version, new.owner, new.effective_date, new.expiry_date, new.study_country_id, new.study_site_id, new.custom_metadata,
          new.author, new.received_date, new.received_as_certified_copy, new.milestone_id, new.org_document_type_id)
         is distinct from
         (old.artifact_num, old.custom_file_name, old.version, old.owner, old.effective_date, old.expiry_date, old.study_country_id, old.study_site_id, old.custom_metadata,
          old.author, old.received_date, old.received_as_certified_copy, old.milestone_id, old.org_document_type_id) then
    raise exception 'Final documents change only through a Revision request or Reclassify' using errcode = '42501';
  end if;
  return new;
end;
$$;

create or replace function documents_snapshot_metadata() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_next integer;
begin
  if (new.artifact_num, new.artifact_name, new.custom_file_name, new.version, new.owner, new.effective_date,
      new.expiry_date, new.study_country_id, new.study_site_id, new.zone, new.custom_metadata,
      new.author, new.received_date, new.received_as_certified_copy, new.milestone_id, new.org_document_type_id)
     is not distinct from
     (old.artifact_num, old.artifact_name, old.custom_file_name, old.version, old.owner, old.effective_date,
      old.expiry_date, old.study_country_id, old.study_site_id, old.zone, old.custom_metadata,
      old.author, old.received_date, old.received_as_certified_copy, old.milestone_id, old.org_document_type_id) then
    return new;
  end if;
  select coalesce(max(version_no), 0) + 1 into v_next from document_metadata_versions where document_id = old.id;
  insert into document_metadata_versions (document_id, org_id, study_id, version_no, snapshot, change_reason, changed_by_id, changed_by_email, changed_at)
  values (old.id, old.org_id, old.study_id, v_next,
          jsonb_build_object('artifact_num', old.artifact_num, 'artifact_name', old.artifact_name, 'zone', old.zone, 'status', old.status,
            'version', old.version, 'owner', old.owner, 'effective_date', old.effective_date, 'expiry_date', old.expiry_date,
            'custom_file_name', old.custom_file_name, 'study_country_id', old.study_country_id, 'study_site_id', old.study_site_id,
            'custom_metadata', old.custom_metadata, 'author', old.author, 'received_date', old.received_date,
            'received_as_certified_copy', old.received_as_certified_copy, 'milestone_id', old.milestone_id,
            'org_document_type_id', old.org_document_type_id),
          coalesce(nullif(current_setting('app.change_reason', true), ''), 'Metadata changed'),
          auth.uid(), jwt_email(), now());
  return new;
end;
$$;

