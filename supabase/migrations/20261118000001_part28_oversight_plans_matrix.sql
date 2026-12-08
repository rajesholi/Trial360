-- Part 28 — oversight sampling and review tasks (OVS-02/03/04), step plan per document (WFL-03), group task members
-- (WFL-06), snapshots per country and site (HLT-06) and the signature matrix (SIG-04). Plan: docs/part28-plan.md (D106–D113).

------------------------------------------------------------------------------
-- 1. Oversight: criteria, sample, review tasks and queries (D106, D107)
------------------------------------------------------------------------------
alter table oversight_activities add column if not exists rationale_type text check (rationale_type is null or rationale_type in ('planned', 'ad_hoc'));
alter table oversight_activities add column if not exists description text check (description is null or length(description) <= 4000);
alter table oversight_activities add column if not exists review_days integer not null default 10 check (review_days between 1 and 365);
alter table oversight_activities add column if not exists criteria jsonb not null default '{}'::jsonb check (jsonb_typeof(criteria) = 'object');
alter table oversight_activities add column if not exists sample_percent integer not null default 100 check (sample_percent between 1 and 100);
alter table oversight_activities add column if not exists initiated_at timestamptz;
alter table oversight_activities add column if not exists initiated_by uuid;

create or replace function oversight_before_write() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform pg_advisory_xact_lock(hashtext('oversight:' || new.study_id));
    new.ref := 'OVS-' || lpad(((select count(*) from oversight_activities where study_id = new.study_id) + 1)::text, 3, '0');
    if new.status not in ('open', 'in_review') then raise exception 'New oversight activities start open'; end if;
    new.completed_by := null; new.completed_at := null; new.signature_event_id := null; new.outcome := null;
    new.initiated_at := null; new.initiated_by := null;
    return new;
  end if;
  if old.status in ('completed', 'cancelled') then raise exception 'This oversight activity is % and cannot change', old.status; end if;
  if coalesce(current_setting('app.oversight_complete', true), '') <> 'on'
     and (new.status = 'completed' or new.completed_by is distinct from old.completed_by or new.signature_event_id is distinct from old.signature_event_id
          or new.completed_at is distinct from old.completed_at or new.outcome is distinct from old.outcome) then
    raise exception 'Complete an oversight activity with its electronic signature';
  end if;
  if coalesce(current_setting('app.oversight_initiate', true), '') <> 'on'
     and (new.initiated_at is distinct from old.initiated_at or new.initiated_by is distinct from old.initiated_by) then
    raise exception 'Initiate an oversight activity through Initiate';
  end if;
  if old.initiated_at is not null and (new.criteria is distinct from old.criteria or new.sample_percent is distinct from old.sample_percent
     or new.review_days is distinct from old.review_days) then
    raise exception 'The selection of an initiated oversight activity cannot change';
  end if;
  if new.status = 'cancelled' and length(trim(coalesce(new.cancel_reason, ''))) < 3 then raise exception 'Give the reason for cancelling'; end if;
  return new;
end;
$$;

create table if not exists oversight_reviews (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  study_id uuid not null references studies(id),
  activity_id uuid not null references oversight_activities(id),
  document_id uuid not null references documents(id),
  assignee uuid not null,
  due_at timestamptz not null,
  status text not null default 'open' check (status in ('open', 'done')),
  outcome text check (outcome is null or outcome in ('no_issue', 'finding')),
  comment text check (comment is null or length(comment) <= 4000),
  completed_by uuid,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (activity_id, document_id),
  check (status <> 'done' or (outcome is not null and completed_by is not null and completed_at is not null))
);
create table if not exists oversight_queries (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  study_id uuid not null references studies(id),
  activity_id uuid not null references oversight_activities(id),
  review_id uuid not null references oversight_reviews(id),
  document_id uuid not null references documents(id),
  body text not null check (length(trim(body)) between 3 and 4000),
  status text not null default 'open' check (status in ('open', 'closed')),
  raised_by uuid not null,
  raised_at timestamptz not null default now(),
  closed_by uuid,
  closed_at timestamptz,
  close_note text check (close_note is null or length(close_note) <= 4000)
);
alter table oversight_reviews enable row level security;
alter table oversight_queries enable row level security;
revoke insert, update, delete, truncate on oversight_reviews, oversight_queries from anon, authenticated;
drop policy if exists "study members read oversight reviews" on oversight_reviews;
create policy "study members read oversight reviews" on oversight_reviews for select
  using (org_id = current_org_id() and can_access_study_id(study_id) and exists (select 1 from documents d where d.id = document_id));
drop policy if exists "study members read oversight queries" on oversight_queries;
create policy "study members read oversight queries" on oversight_queries for select
  using (org_id = current_org_id() and can_access_study_id(study_id) and exists (select 1 from documents d where d.id = document_id));
drop trigger if exists aa_closed_study_guard on oversight_reviews;
create trigger aa_closed_study_guard before insert or update or delete on oversight_reviews for each row execute function closed_study_guard();
drop trigger if exists aa_closed_study_guard on oversight_queries;
create trigger aa_closed_study_guard before insert or update or delete on oversight_queries for each row execute function closed_study_guard();

-- Documents of a study that match oversight criteria and that the caller can see.
create or replace function oversight_matching(p_study uuid, p_criteria jsonb) returns table (document_id uuid)
language plpgsql stable security definer set search_path = public as $$
declare
  s studies;
  v_status text[] := coalesce(nullif(array(select jsonb_array_elements_text(p_criteria -> 'statuses')), '{}'), '{Approved}');
  v_zones text[] := array(select jsonb_array_elements_text(coalesce(p_criteria -> 'zones', '[]')));
  v_arts text[] := array(select jsonb_array_elements_text(coalesce(p_criteria -> 'artifacts', '[]')));
  v_levels text[] := array(select jsonb_array_elements_text(coalesce(p_criteria -> 'levels', '[]')));
  v_countries uuid[] := array(select jsonb_array_elements_text(coalesce(p_criteria -> 'countries', '[]'))::uuid);
  v_sites uuid[] := array(select jsonb_array_elements_text(coalesce(p_criteria -> 'sites', '[]'))::uuid);
begin
  select * into s from studies where id = p_study;
  if not found or not can_access_study_id(s.id) then raise exception 'Not found' using errcode = '42501'; end if;
  return query
    select d.id from documents d
    where d.org_id = s.org_id and d.study_id = s.study_id and d.deleted_at is null and d.file_path is not null
      and d.status = any (v_status)
      and (cardinality(v_zones) = 0 or split_part(coalesce(d.artifact_num, ''), '.', 1) = any (v_zones))
      and (cardinality(v_arts) = 0 or d.artifact_num = any (v_arts))
      and (cardinality(v_levels) = 0 or (case when d.study_site_id is not null then 'site' when d.study_country_id is not null then 'country' else 'study' end) = any (v_levels))
      and (cardinality(v_countries) = 0 or d.study_country_id = any (v_countries))
      and (cardinality(v_sites) = 0 or d.study_site_id = any (v_sites))
      and document_visible_to(auth.uid(), d.id);
end;
$$;
revoke all on function oversight_matching(uuid, jsonb) from public, anon;
grant execute on function oversight_matching(uuid, jsonb) to authenticated;

-- "Check targeted artifacts" (OVS-03): how many documents match and how many the sample takes.
create or replace function oversight_preview(p_study uuid, p_criteria jsonb, p_percent integer) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('matching', count(*), 'sample', ceil(count(*) * greatest(1, least(100, coalesce(p_percent, 100))) / 100.0)::integer)
  from oversight_matching(p_study, p_criteria);
$$;
revoke all on function oversight_preview(uuid, jsonb, integer) from public, anon;
grant execute on function oversight_preview(uuid, jsonb, integer) to authenticated;

-- Initiate (OVS-04): draw the sample at random and create one review task per document, shared among the assignees.
create or replace function initiate_oversight(p_activity uuid) returns integer
language plpgsql security definer set search_path = public as $$
declare
  a oversight_activities;
  v_code text;
  v_n integer;
  v_k integer;
begin
  select * into a from oversight_activities where id = p_activity for update;
  if not found or not can_access_study_id(a.study_id) then raise exception 'Not found' using errcode = '42501'; end if;
  if not has_org_permission(a.org_id, 'run_quality_checks') then raise exception 'Only quality leads can initiate oversight' using errcode = '42501'; end if;
  if a.initiated_at is not null then raise exception 'This oversight activity was already initiated'; end if;
  if a.status not in ('open', 'in_review') then raise exception 'This oversight activity is %', a.status; end if;
  if cardinality(a.assignees) = 0 then raise exception 'Assign at least one reviewer first'; end if;
  select count(*) into v_n from oversight_matching(a.study_id, a.criteria);
  v_k := ceil(v_n * a.sample_percent / 100.0)::integer;
  if v_k = 0 then raise exception 'No documents match the selection criteria'; end if;
  insert into oversight_reviews (org_id, study_id, activity_id, document_id, assignee, due_at)
  select a.org_id, a.study_id, a.id, x.document_id, a.assignees[((row_number() over ()) - 1) % cardinality(a.assignees) + 1], now() + make_interval(days => a.review_days)
  from (select m.document_id from oversight_matching(a.study_id, a.criteria) m order by random() limit v_k) x;
  perform set_config('app.oversight_initiate', 'on', true);
  update oversight_activities set status = 'in_review', initiated_at = now(), initiated_by = auth.uid(), change_reason = 'Oversight initiated' where id = a.id;
  perform set_config('app.oversight_initiate', 'off', true);
  select study_id into v_code from studies where id = a.study_id;
  insert into audit_trail (user_id, user_email, org_id, action, study_id, field_changed, old_value, new_value)
  values (auth.uid(), coalesce(jwt_email(), 'system'), a.org_id, 'Oversight initiated', v_code, 'oversight_activities:' || a.ref,
          v_n || ' matching', v_k || ' sampled (' || a.sample_percent || '%) for ' || cardinality(a.assignees) || ' reviewer(s)');
  return v_k;
end;
$$;
revoke all on function initiate_oversight(uuid) from public, anon;
grant execute on function initiate_oversight(uuid) to authenticated;

create or replace function complete_oversight_review(p_review uuid, p_outcome text, p_comment text) returns void
language plpgsql security definer set search_path = public as $$
declare
  r oversight_reviews;
  v_code text;
begin
  select * into r from oversight_reviews where id = p_review for update;
  if not found or not can_access_study_id(r.study_id) or not document_visible_to(auth.uid(), r.document_id) then raise exception 'Not found' using errcode = '42501'; end if;
  if r.assignee <> auth.uid() and not has_org_permission(r.org_id, 'run_quality_checks') then
    raise exception 'This review is assigned to someone else' using errcode = '42501';
  end if;
  if r.status <> 'open' then raise exception 'This review is already done'; end if;
  if p_outcome not in ('no_issue', 'finding') then raise exception 'Choose No issue or Finding'; end if;
  if p_outcome = 'finding' and length(trim(coalesce(p_comment, ''))) < 3 then raise exception 'Describe the finding'; end if;
  update oversight_reviews set status = 'done', outcome = p_outcome, comment = nullif(trim(coalesce(p_comment, '')), ''),
    completed_by = auth.uid(), completed_at = now() where id = r.id;
  if p_outcome = 'finding' then
    insert into oversight_queries (org_id, study_id, activity_id, review_id, document_id, body, raised_by)
    values (r.org_id, r.study_id, r.activity_id, r.id, r.document_id, trim(p_comment), auth.uid());
  end if;
  select study_id into v_code from studies where id = r.study_id;
  insert into audit_trail (user_id, user_email, org_id, action, study_id, document_id, field_changed, new_value)
  values (auth.uid(), coalesce(jwt_email(), 'system'), r.org_id, 'Oversight review recorded', v_code, r.document_id, 'oversight_reviews:' || r.id,
          p_outcome || coalesce(': ' || nullif(trim(coalesce(p_comment, '')), ''), ''));
end;
$$;
revoke all on function complete_oversight_review(uuid, text, text) from public, anon;
grant execute on function complete_oversight_review(uuid, text, text) to authenticated;

create or replace function close_oversight_query(p_query uuid, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare
  q oversight_queries;
  a oversight_activities;
  v_code text;
begin
  select * into q from oversight_queries where id = p_query for update;
  if not found or not can_access_study_id(q.study_id) or not document_visible_to(auth.uid(), q.document_id) then raise exception 'Not found' using errcode = '42501'; end if;
  select * into a from oversight_activities where id = q.activity_id;
  if not has_org_permission(q.org_id, 'run_quality_checks') and not (auth.uid() = any (a.assignees)) then
    raise exception 'Only an assignee or a quality lead can close this query' using errcode = '42501';
  end if;
  if q.status <> 'open' then raise exception 'This query is already closed'; end if;
  if length(trim(coalesce(p_note, ''))) < 3 then raise exception 'Say how the query was resolved'; end if;
  update oversight_queries set status = 'closed', closed_by = auth.uid(), closed_at = now(), close_note = trim(p_note) where id = q.id;
  select study_id into v_code from studies where id = q.study_id;
  insert into audit_trail (user_id, user_email, org_id, action, study_id, document_id, field_changed, old_value, new_value)
  values (auth.uid(), coalesce(jwt_email(), 'system'), q.org_id, 'Oversight query closed', v_code, q.document_id, 'oversight_queries:' || q.id, 'open', trim(p_note));
end;
$$;
revoke all on function close_oversight_query(uuid, text) from public, anon;
grant execute on function close_oversight_query(uuid, text) to authenticated;

create or replace function complete_oversight(p_activity uuid, p_outcome text, p_reauth uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  a oversight_activities;
  s studies;
  v_sig uuid;
begin
  select * into a from oversight_activities where id = p_activity for update;
  if not found or not can_access_study_id(a.study_id) then raise exception 'Not found' using errcode = '42501'; end if;
  if not has_org_permission(a.org_id, 'run_quality_checks') and not (auth.uid() = any (a.assignees)) then
    raise exception 'Only an assignee or a quality lead can complete this activity' using errcode = '42501';
  end if;
  if a.status not in ('open', 'in_review') then raise exception 'This oversight activity is already %', a.status; end if;
  if exists (select 1 from oversight_reviews where activity_id = a.id and status = 'open') then
    raise exception 'Every sampled document must be reviewed first';
  end if;
  if exists (select 1 from oversight_queries where activity_id = a.id and status = 'open') then
    raise exception 'Close every oversight query first';
  end if;
  if length(trim(coalesce(p_outcome, ''))) < 3 then raise exception 'Record the outcome of the review'; end if;
  select * into s from studies where id = a.study_id;
  v_sig := sign_study_event(s, 'oversight_review', 'Oversight review completed', p_reauth, 'oversight_review');
  perform set_config('app.oversight_complete', 'on', true);
  update oversight_activities set status = 'completed', outcome = trim(p_outcome), completed_by = auth.uid(), completed_at = now(),
    signature_event_id = v_sig, change_reason = 'Completed with electronic signature' where id = a.id;
  perform set_config('app.oversight_complete', 'off', true);
end;
$$;

------------------------------------------------------------------------------
-- 2. Step plan per document (D108, WFL-03)
------------------------------------------------------------------------------
alter table intake_items add column if not exists planned_steps jsonb check (planned_steps is null or jsonb_typeof(planned_steps) = 'array');
alter table documents add column if not exists planned_steps jsonb check (planned_steps is null or jsonb_typeof(planned_steps) = 'array');

create or replace function validate_planned_steps(p jsonb) returns void
language plpgsql stable security definer set search_path = public as $$
declare
  v_step jsonb;
  v_type text;
  v_seen_qc boolean := false;
begin
  if p is null then return; end if;
  if jsonb_array_length(p) = 0 or jsonb_array_length(p) > 10 then raise exception 'A step plan has 1 to 10 steps'; end if;
  for v_step in select * from jsonb_array_elements(p) loop
    v_type := v_step ->> 'step_type';
    if v_type not in ('collaboration', 'inbound_qc', 'post_approval_qc') then raise exception 'Unknown step type %', coalesce(v_type, '(none)'); end if;
    if coalesce((v_step ->> 'duration_days')::integer, 5) not between 1 and 365 then raise exception 'Each step needs 1 to 365 days'; end if;
    if v_type = 'collaboration' then
      if v_seen_qc then raise exception 'Collaboration steps come before the QC steps'; end if;
      if v_step ->> 'assignee_role' is not null and not exists (select 1 from role_permissions where role = v_step ->> 'assignee_role' and permission = 'upload_document') then
        raise exception 'Role % cannot contribute documents', v_step ->> 'assignee_role';
      end if;
    else
      v_seen_qc := true;
      if v_step ->> 'assignee_role' is not null and not exists (select 1 from role_permissions where role = v_step ->> 'assignee_role' and permission = 'approve_document') then
        raise exception 'Role % cannot approve documents', v_step ->> 'assignee_role';
      end if;
    end if;
  end loop;
  if not v_seen_qc then raise exception 'A step plan needs at least one QC step'; end if;
end;
$$;

create or replace function planned_steps_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.planned_steps is not distinct from old.planned_steps then return new; end if;
  if tg_table_name = 'documents' and tg_op = 'UPDATE' and old.status is distinct from 'Draft'
     and coalesce(current_setting('app.qc_workflow', true), '') <> 'on' then
    raise exception 'The step plan can change only while the document is a Draft';
  end if;
  perform validate_planned_steps(new.planned_steps);
  return new;
end;
$$;
drop trigger if exists intake_items_f_planned_steps on intake_items;
create trigger intake_items_f_planned_steps before insert or update on intake_items for each row execute function planned_steps_guard();
drop trigger if exists documents_planned_steps on documents;
create trigger documents_planned_steps before insert or update on documents for each row execute function planned_steps_guard();

-- The document's own plan, when it has one, decides the next step; otherwise the File Plan does.
create or replace function open_qc_task(p_doc documents, p_study uuid, p_after integer, p_cycle integer) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_step record;
  v_version uuid;
  v_task uuid;
begin
  if p_doc.planned_steps is not null then
    select x.ord::integer as step_position, x.s ->> 'step_type' as step_type, x.s ->> 'assignee_role' as assignee_role, (x.s ->> 'duration_days')::integer as duration_days
      into v_step from jsonb_array_elements(p_doc.planned_steps) with ordinality as x(s, ord)
      where x.ord > p_after order by x.ord limit 1;
  else
    select * into v_step from file_plan_for(p_doc.org_id, p_doc.artifact_num) f where f.step_position > p_after order by f.step_position limit 1;
  end if;
  if v_step.step_type is null then return null; end if;
  select id into v_version from document_file_versions where document_id = p_doc.id order by version_no desc limit 1;
  insert into document_tasks (org_id, study_id, document_id, file_version_id, task_type, position, cycle, assignee_role, due_at)
  values (p_doc.org_id, p_study, p_doc.id, v_version, v_step.step_type, v_step.step_position, p_cycle, v_step.assignee_role,
          now() + make_interval(days => coalesce(v_step.duration_days, 5)))
  returning id into v_task;
  return v_task;
end;
$$;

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
    author, received_date, received_as_certified_copy, milestone_id, org_document_type_id, planned_steps
  ) values (
    v_code, auth.uid(), r.org_id, v_art.artifact_num, v_art.artifact_name, v_art.zone_num,
    coalesce(r.version_label, ''), 'Draft', coalesce(r.owner, ''),
    coalesce(r.effective_date::text, ''), r.expiry_date::text, r.file_path, r.file_name, r.file_type, r.file_size_bytes,
    r.file_size_bytes, r.file_hash, coalesce(nullif(trim(r.title), ''), r.file_name), coalesce(r.notes, ''),
    r.study_country_id, r.study_site_id, r.custom_metadata,
    nullif(trim(coalesce(r.author, '')), ''), r.received_date, r.received_as_certified_copy, r.milestone_id, r.org_document_type_id, r.planned_steps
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

-- "Sync with File Plan" (WFL-03): drop the document's own plan so the current File Plan applies again. Drafts only; audited.
create or replace function sync_document_file_plan(p_document uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  d documents;
begin
  select * into d from documents where id = p_document and deleted_at is null for update;
  if not found or not document_visible_to(auth.uid(), d.id) then raise exception 'Not found' using errcode = '42501'; end if;
  if not has_org_permission(d.org_id, 'upload_document') then raise exception 'Your role does not allow this' using errcode = '42501'; end if;
  if d.status <> 'Draft' then raise exception 'Only a Draft can be synced with the File Plan'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Give a reason for the change'; end if;
  if d.planned_steps is null then raise exception 'This document already follows the File Plan'; end if;
  update documents set planned_steps = null where id = d.id;
  insert into audit_trail (user_id, org_id, action, document_id, study_id, field_changed, old_value, new_value, document_name)
  values (auth.uid(), d.org_id, 'Synced with File Plan', d.id, d.study_id, 'planned_steps', d.planned_steps::text, 'File Plan: ' || trim(p_reason),
          coalesce(nullif(d.custom_file_name, ''), d.file_name));
end;
$$;
revoke all on function sync_document_file_plan(uuid, text) from public, anon;
grant execute on function sync_document_file_plan(uuid, text) to authenticated;

------------------------------------------------------------------------------
-- 3. Group task members (D109, WFL-06)
------------------------------------------------------------------------------
create or replace function task_group_members(p_task uuid) returns table (user_id uuid, name text, role text)
language plpgsql stable security definer set search_path = public as $$
declare
  t document_tasks;
begin
  select * into t from document_tasks where id = p_task;
  if not found or not can_access_study_id(t.study_id) then raise exception 'Not found' using errcode = '42501'; end if;
  return query
    select ur.user_id, coalesce(nullif(trim(ur.display_name), ''), nullif(trim(ur.full_name), ''), ur.email), ur.role
    from user_roles ur
    join role_permissions rp on rp.role = ur.role and rp.permission = case when t.task_type = 'collaboration' then 'upload_document' else 'approve_document' end
    where ur.org_id = t.org_id and ur.is_active
      and (t.assignee_user is null or t.assignee_user = ur.user_id)
      and (t.assignee_role is null or t.assignee_role = ur.role)
      and document_visible_to(ur.user_id, t.document_id)
    order by 2;
end;
$$;
revoke all on function task_group_members(uuid) from public, anon;
grant execute on function task_group_members(uuid) to authenticated;

------------------------------------------------------------------------------
-- 4. Snapshots per country and site (D111, HLT-06)
------------------------------------------------------------------------------
alter table health_snapshots add column if not exists scopes jsonb;

------------------------------------------------------------------------------
-- 5. Signature matrix (D112, SIG-04): reference data, changed only by migration (change control)
------------------------------------------------------------------------------
create table if not exists signature_matrix (
  action text primary key,
  label text not null,
  control text not null check (control in ('signature', 'attestation', 'configurable')),
  meaning text not null,
  where_used text not null,
  sort integer not null
);
alter table signature_matrix enable row level security;
revoke insert, update, delete, truncate on signature_matrix from anon, authenticated;
drop policy if exists "everyone reads the matrix" on signature_matrix;
create policy "everyone reads the matrix" on signature_matrix for select to authenticated using (true);
insert into signature_matrix (action, label, control, meaning, where_used, sort) values
  ('qc_decision', 'QC decision (accept / reject)', 'configurable', 'Reviewed and accepted / Reviewed and rejected', 'Study Tasks', 1),
  ('reclassify', 'Reclassify a Final document', 'attestation', 'Reclassified, with reason', 'Navigator', 2),
  ('revision', 'Revision filed as Final', 'attestation', 'Revision approved', 'Navigator', 3),
  ('deletion_approval', 'Approve deletion of a Final document', 'signature', 'Deletion approved', 'Navigator', 4),
  ('certified_copy', 'Certify a copy as true to its original', 'signature', 'Certified as a true copy of the original', 'Navigator', 5),
  ('import_acceptance', 'Accept a reconciled import', 'signature', 'Import reconciled and accepted', 'Migration & import', 6),
  ('taxonomy_migration', 'Approve a taxonomy migration', 'signature', 'Mapping approved', 'TMF Configuration', 7),
  ('oversight_review', 'Complete an oversight activity', 'signature', 'Oversight review completed', 'Risk & oversight', 8),
  ('archive_approval', 'Approve an archive or transfer package', 'signature', 'Archive package approved', 'Archive & retention', 9),
  ('study_closeout', 'Close a study', 'signature', 'Study TMF closed', 'Study lifecycle', 10),
  ('study_reopen', 'Reopen a closed study', 'signature', 'Study TMF reopened', 'Study lifecycle', 11),
  ('study_archive', 'Archive a study', 'signature', 'Study TMF archived', 'Study lifecycle', 12)
on conflict (action) do update set label = excluded.label, control = excluded.control, meaning = excluded.meaning, where_used = excluded.where_used, sort = excluded.sort;
