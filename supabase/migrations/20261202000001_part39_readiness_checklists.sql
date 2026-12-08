-- Part 39 — readiness checklists per inspection type (HLT-07). Plan: docs/part39-plan.md (D188–D192).
-- Templates per organisation (run_quality_checks manages them); a check in a study copies the template's items, is
-- answered Yes / No / N/A and, once complete, is read-only. No deletes; the database stamps every time and actor,
-- and structure_audit records each change with its reason.

------------------------------------------------------------------------------
-- Templates
------------------------------------------------------------------------------
create table if not exists readiness_checklists (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  name text not null check (length(trim(name)) between 1 and 120),
  inspection_type text not null check (inspection_type in ('sponsor_audit', 'regulatory_inspection', 'site_inspection', 'internal_audit', 'other')),
  description text check (description is null or length(description) <= 2000),
  active boolean not null default true,
  change_reason text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_by uuid,
  updated_at timestamptz,
  row_version integer not null default 1
);
create unique index if not exists readiness_checklists_name on readiness_checklists (org_id, lower(trim(name)));

create table if not exists readiness_checklist_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  checklist_id uuid not null references readiness_checklists(id),
  position integer not null check (position between 1 and 500),
  text text not null check (length(trim(text)) between 1 and 500),
  guidance text check (guidance is null or length(guidance) <= 2000),
  zone text check (zone is null or zone ~ '^(0[1-9]|1[01])$'),
  removed_at timestamptz,
  change_reason text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_by uuid,
  updated_at timestamptz,
  row_version integer not null default 1
);
create index if not exists readiness_checklist_items_list on readiness_checklist_items (checklist_id, position) where removed_at is null;

------------------------------------------------------------------------------
-- Checks in a study
------------------------------------------------------------------------------
create table if not exists readiness_checks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  study_id uuid not null references studies(id),
  checklist_id uuid not null references readiness_checklists(id),
  title text not null check (length(trim(title)) between 1 and 160),
  inspection_type text not null,
  status text not null default 'open' check (status in ('open', 'completed')),
  completed_at timestamptz,
  completed_by uuid,
  result jsonb,
  change_reason text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_by uuid,
  updated_at timestamptz,
  row_version integer not null default 1
);
create index if not exists readiness_checks_study on readiness_checks (study_id, created_at desc);

create table if not exists readiness_check_answers (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  study_id uuid not null references studies(id),
  check_id uuid not null references readiness_checks(id),
  item_id uuid references readiness_checklist_items(id),
  position integer not null,
  text text not null,
  guidance text,
  zone text,
  answer text check (answer in ('yes', 'no', 'na')),
  note text check (note is null or length(note) <= 2000),
  answered_by uuid,
  answered_at timestamptz,
  change_reason text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_by uuid,
  updated_at timestamptz,
  row_version integer not null default 1
);
create index if not exists readiness_check_answers_check on readiness_check_answers (check_id, position);

------------------------------------------------------------------------------
-- Guards
------------------------------------------------------------------------------
create or replace function readiness_items_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if not exists (select 1 from readiness_checklists c where c.id = new.checklist_id and c.org_id = new.org_id) then
      raise exception 'Checklist not found';
    end if;
    new.removed_at := null;
    return new;
  end if;
  if new.checklist_id is distinct from old.checklist_id then raise exception 'An item cannot move to another checklist'; end if;
  if old.removed_at is not null then raise exception 'This item was removed'; end if;
  if new.removed_at is not null then new.removed_at := now(); end if;
  return new;
end;
$$;

-- A check changes only through complete_readiness_check(); a completed check never changes.
create or replace function readiness_checks_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if coalesce(current_setting('app.readiness_check', true), '') <> 'on' then
      raise exception 'Start a check with start_readiness_check()';
    end if;
    new.status := 'open'; new.completed_at := null; new.completed_by := null; new.result := null;
    return new;
  end if;
  if old.status = 'completed' then raise exception 'This check is complete and read-only'; end if;
  if coalesce(current_setting('app.readiness_check', true), '') <> 'on' then
    raise exception 'Complete a check with complete_readiness_check()';
  end if;
  if new.checklist_id is distinct from old.checklist_id or new.inspection_type is distinct from old.inspection_type then
    raise exception 'A check''s checklist cannot change';
  end if;
  return new;
end;
$$;

-- Only the answer and note change; the item copied at the start stays as it was. A "No" needs a note.
create or replace function readiness_answers_guard() returns trigger
language plpgsql set search_path = public as $$
declare v_status text;
begin
  if tg_op = 'INSERT' then
    if coalesce(current_setting('app.readiness_check', true), '') <> 'on' then
      raise exception 'Items are added when the check starts';
    end if;
    new.answer := null; new.note := null; new.answered_by := null; new.answered_at := null;
    return new;
  end if;
  select status into v_status from readiness_checks where id = old.check_id;
  if v_status = 'completed' then raise exception 'This check is complete and read-only'; end if;
  if new.check_id is distinct from old.check_id or new.item_id is distinct from old.item_id
     or new.position is distinct from old.position or new.text is distinct from old.text
     or new.guidance is distinct from old.guidance or new.zone is distinct from old.zone then
    raise exception 'Only the answer and note can change';
  end if;
  if new.answer = 'no' and length(trim(coalesce(new.note, ''))) < 3 then
    raise exception 'Say what is missing when the answer is No';
  end if;
  if new.answer is distinct from old.answer or new.note is distinct from old.note then
    new.answered_by := auth.uid();
    new.answered_at := now();
  else
    new.answered_by := old.answered_by;
    new.answered_at := old.answered_at;
  end if;
  return new;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['readiness_checklists', 'readiness_checklist_items', 'readiness_checks', 'readiness_check_answers'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke delete, truncate on %I from anon, authenticated', t);
    execute format('drop trigger if exists %1$s_a_insert on %1$I', t);
    execute format('create trigger %1$s_a_insert before insert on %1$I for each row execute function structure_before_insert()', t);
    execute format('drop trigger if exists %1$s_a_update on %1$I', t);
    execute format('create trigger %1$s_a_update before update on %1$I for each row execute function structure_before_update()', t);
    execute format('drop trigger if exists %1$s_audit on %1$I', t);
    execute format('create trigger %1$s_audit after insert or update on %1$I for each row execute function structure_audit()', t);
  end loop;
  foreach t in array array['readiness_checks', 'readiness_check_answers'] loop
    execute format('drop trigger if exists aa_closed_study_guard on %I', t);
    execute format('create trigger aa_closed_study_guard before insert or update or delete on %I for each row execute function closed_study_guard()', t);
  end loop;
end $$;

drop trigger if exists readiness_checklist_items_b_guard on readiness_checklist_items;
create trigger readiness_checklist_items_b_guard before insert or update on readiness_checklist_items for each row execute function readiness_items_guard();
drop trigger if exists readiness_checks_b_guard on readiness_checks;
create trigger readiness_checks_b_guard before insert or update on readiness_checks for each row execute function readiness_checks_guard();
drop trigger if exists readiness_check_answers_b_guard on readiness_check_answers;
create trigger readiness_check_answers_b_guard before insert or update on readiness_check_answers for each row execute function readiness_answers_guard();

------------------------------------------------------------------------------
-- Row-level security
------------------------------------------------------------------------------
drop policy if exists "org members read" on readiness_checklists;
create policy "org members read" on readiness_checklists for select to authenticated using (org_id = current_org_id());
drop policy if exists "quality leads add" on readiness_checklists;
create policy "quality leads add" on readiness_checklists for insert to authenticated
  with check (org_id = current_org_id() and user_has_permission('run_quality_checks'));
drop policy if exists "quality leads change" on readiness_checklists;
create policy "quality leads change" on readiness_checklists for update to authenticated
  using (org_id = current_org_id() and user_has_permission('run_quality_checks')) with check (org_id = current_org_id());

drop policy if exists "org members read" on readiness_checklist_items;
create policy "org members read" on readiness_checklist_items for select to authenticated using (org_id = current_org_id());
drop policy if exists "quality leads add" on readiness_checklist_items;
create policy "quality leads add" on readiness_checklist_items for insert to authenticated
  with check (org_id = current_org_id() and user_has_permission('run_quality_checks'));
drop policy if exists "quality leads change" on readiness_checklist_items;
create policy "quality leads change" on readiness_checklist_items for update to authenticated
  using (org_id = current_org_id() and user_has_permission('run_quality_checks')) with check (org_id = current_org_id());

drop policy if exists "study members read" on readiness_checks;
create policy "study members read" on readiness_checks for select to authenticated using (can_access_study_id(study_id));

drop policy if exists "study members read" on readiness_check_answers;
create policy "study members read" on readiness_check_answers for select to authenticated using (can_access_study_id(study_id));
drop policy if exists "quality leads answer" on readiness_check_answers;
create policy "quality leads answer" on readiness_check_answers for update to authenticated
  using (can_access_study_id(study_id) and user_has_permission('run_quality_checks')) with check (can_access_study_id(study_id));

------------------------------------------------------------------------------
-- Functions
------------------------------------------------------------------------------
create or replace function start_readiness_check(p_study_id uuid, p_checklist_id uuid, p_title text default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_list readiness_checklists%rowtype;
  v_org uuid;
  v_id uuid;
begin
  if not can_access_study_id(p_study_id) then raise exception 'Study not found'; end if;
  if not user_has_permission('run_quality_checks') then raise exception 'You do not have permission to run readiness checks'; end if;
  select org_id into v_org from studies where id = p_study_id;
  select * into v_list from readiness_checklists where id = p_checklist_id and org_id = v_org;
  if not found then raise exception 'Checklist not found'; end if;
  if not v_list.active then raise exception 'This checklist is switched off'; end if;
  if not exists (select 1 from readiness_checklist_items where checklist_id = v_list.id and removed_at is null) then
    raise exception 'This checklist has no items';
  end if;

  perform set_config('app.readiness_check', 'on', true);
  insert into readiness_checks (org_id, study_id, checklist_id, title, inspection_type, change_reason)
  values (v_org, p_study_id, v_list.id, coalesce(nullif(trim(p_title), ''), v_list.name), v_list.inspection_type, 'Check started')
  returning id into v_id;
  insert into readiness_check_answers (org_id, study_id, check_id, item_id, position, text, guidance, zone)
  select v_org, p_study_id, v_id, i.id, row_number() over (order by i.position, i.created_at), i.text, i.guidance, i.zone
  from readiness_checklist_items i where i.checklist_id = v_list.id and i.removed_at is null;
  perform set_config('app.readiness_check', 'off', true);
  return v_id;
end;
$$;

create or replace function complete_readiness_check(p_check_id uuid, p_reason text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_check readiness_checks%rowtype;
  v_result jsonb;
begin
  select * into v_check from readiness_checks where id = p_check_id;
  if not found or not can_access_study_id(v_check.study_id) then raise exception 'Check not found'; end if;
  if not user_has_permission('run_quality_checks') then raise exception 'You do not have permission to run readiness checks'; end if;
  if v_check.status = 'completed' then raise exception 'This check is already complete'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Give a reason of at least 3 characters'; end if;
  if exists (select 1 from readiness_check_answers where check_id = p_check_id and answer is null) then
    raise exception 'Answer every item before completing the check';
  end if;
  select jsonb_build_object(
    'yes', count(*) filter (where answer = 'yes'),
    'no', count(*) filter (where answer = 'no'),
    'na', count(*) filter (where answer = 'na'),
    'total', count(*))
  into v_result from readiness_check_answers where check_id = p_check_id;

  perform set_config('app.readiness_check', 'on', true);
  update readiness_checks set status = 'completed', completed_at = now(), completed_by = auth.uid(), result = v_result,
    change_reason = trim(p_reason)
  where id = p_check_id;
  perform set_config('app.readiness_check', 'off', true);
  return v_result;
end;
$$;

-- Four starting templates (D189). Runs as the caller, so the template policies and audit apply.
create or replace function install_standard_readiness_checklists(p_reason text)
returns integer
language plpgsql security invoker set search_path = public as $$
declare
  v_lists jsonb := $j$[
    {"name": "Sponsor audit", "type": "sponsor_audit",
     "description": "Before a sponsor or CRO audit of the TMF.",
     "items": [
       ["Every expected artifact for the study, its countries and sites has a placeholder or a filed record", "01"],
       ["No critical or major Health findings are open without an accepted reason", null],
       ["Documents awaiting QC are fewer than the agreed threshold and none is older than 30 days", null],
       ["Protocol, all amendments and their approvals are filed and Final", "02"],
       ["Investigator Brochure versions and acknowledgements are filed", "02"],
       ["Monitoring visit reports and follow-up letters are filed for every visit to date", "05"],
       ["Delegation logs and CVs/GCP training for site staff are current", "05"],
       ["Vendor contracts and oversight records are filed", "01"],
       ["The audit trail can be shown for a sample of records on request", null]
     ]},
    {"name": "Regulatory inspection", "type": "regulatory_inspection",
     "description": "Before an FDA (BIMO), EMA or MHRA GCP inspection.",
     "items": [
       ["TMF is complete, contemporaneous and the completeness score is at or above the inspection target", null],
       ["Inspection Mode access is prepared for the inspectors, with the agreed scope", null],
       ["Regulatory approvals and notifications are filed for every country", "03"],
       ["Ethics approvals, membership lists and correspondence are filed for every site", "04"],
       ["Safety reporting (SUSARs, DSURs, IB updates) is filed and submissions are traceable", "07"],
       ["IP accountability, shipping and temperature records are filed", "06"],
       ["Signed informed consent form versions are filed with their approvals", "04"],
       ["Data management and statistical plans and their approvals are filed", "10"],
       ["Computerised system validation evidence is available (IQ/OQ/PQ, Part 11 matrix)", null],
       ["A storyboard and the people who will present each area are agreed", null]
     ]},
    {"name": "Site inspection", "type": "site_inspection",
     "description": "Before a regulatory inspection at an investigator site.",
     "items": [
       ["Site activation package (contract, approvals, SIV report) is filed", "05"],
       ["Delegation log, CVs, licences and GCP training are current for every site person", "05"],
       ["Subject screening and enrolment logs are filed", "05"],
       ["Monitoring visit reports and follow-up letters for the site are filed", "05"],
       ["Protocol deviations at the site are recorded with their assessment", "05"],
       ["IP accountability at the site reconciles", "06"],
       ["Site-specific ethics approvals and consent versions are filed", "04"],
       ["Laboratory certifications and normal ranges used by the site are filed", "08"]
     ]},
    {"name": "Internal audit", "type": "internal_audit",
     "description": "Periodic internal quality review of the TMF.",
     "items": [
       ["A QC sample of filed documents was reviewed and findings recorded", null],
       ["Oversight activities due this period are complete", null],
       ["Placeholders marked not required have a reason", null],
       ["Documents with expiry dates (licences, certificates) are current or replaced", null],
       ["Access to the study was reviewed and leavers removed", null],
       ["Open document queries and returned documents are being worked", null]
     ]}
  ]$j$::jsonb;
  v_list jsonb;
  v_id uuid;
  v_pos integer;
  v_item jsonb;
  v_count integer := 0;
begin
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Give a reason of at least 3 characters'; end if;
  for v_list in select * from jsonb_array_elements(v_lists) loop
    if exists (select 1 from readiness_checklists where org_id = current_org_id() and lower(trim(name)) = lower(v_list ->> 'name')) then
      continue;
    end if;
    insert into readiness_checklists (org_id, name, inspection_type, description, change_reason)
    values (current_org_id(), v_list ->> 'name', v_list ->> 'type', v_list ->> 'description', trim(p_reason))
    returning id into v_id;
    v_pos := 0;
    for v_item in select * from jsonb_array_elements(v_list -> 'items') loop
      v_pos := v_pos + 1;
      insert into readiness_checklist_items (org_id, checklist_id, position, text, zone, change_reason)
      values (current_org_id(), v_id, v_pos, v_item ->> 0, v_item ->> 1, trim(p_reason));
    end loop;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

revoke execute on function start_readiness_check(uuid, uuid, text) from public, anon;
revoke execute on function complete_readiness_check(uuid, text) from public, anon;
revoke execute on function install_standard_readiness_checklists(text) from public, anon;
grant execute on function start_readiness_check(uuid, uuid, text) to authenticated;
grant execute on function complete_readiness_check(uuid, text) to authenticated;
grant execute on function install_standard_readiness_checklists(text) to authenticated;

notify pgrst, 'reload schema';
