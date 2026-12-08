-- Part 33b — Medical device studies (docs/part33-plan.md D148–D150).
--
-- * studies.product_type: drug (default) | biologic | device | combination. Changed only through
--   set_study_product_type() (edit_study, reason, audited), which also switches the Reference Model's device-only
--   artifacts on or off in the study's tmf_config (02.01.10 Report of Prior Investigations, 05.02.19 Investigators
--   Agreement (Device): sponsor_doc false, device_sponsor_doc true). Existing studies are not changed by this migration.
-- * plan_template_items.applies_to: all (default) | drug | device. generate_placeholders() — used by apply_plan()
--   and the milestone trigger — skips items that do not apply to the study (combination takes both; biologic = drug).
-- * install_device_pack(reason): organisation document types for device records mapped to Reference Model artifacts,
--   plus plan items for the two device-only artifacts (applies_to = device). Existing names/items are skipped.

alter table studies add column if not exists product_type text not null default 'drug'
  check (product_type in ('drug', 'biologic', 'device', 'combination'));
alter table plan_template_items add column if not exists applies_to text not null default 'all'
  check (applies_to in ('all', 'drug', 'device'));

-- product_type changes only through set_study_product_type() (same pattern as is_training, Part 23).
create or replace function studies_product_type_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;
  if tg_op = 'UPDATE' and new.product_type is distinct from old.product_type
     and coalesce(current_setting('app.study_product_type', true), '') <> 'on' then
    raise exception 'Use "Product type" in the study settings to change this' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists studies_product_type_guard on studies;
create trigger studies_product_type_guard before update on studies for each row execute function studies_product_type_guard();

-- Whether a plan item or artifact applies to a study's product type.
create or replace function plan_item_applies(p_applies_to text, p_product_type text) returns boolean
language sql immutable as $$
  select case p_applies_to
    when 'all' then true
    when 'device' then p_product_type in ('device', 'combination')
    when 'drug' then p_product_type in ('drug', 'biologic', 'combination')
    else false end;
$$;

create or replace function set_study_product_type(p_study uuid, p_type text, p_reason text) returns integer
language plpgsql security definer set search_path = public as $$
declare
  s studies;
  v_device boolean := p_type in ('device', 'combination');
  v_changed integer;
begin
  if p_type not in ('drug', 'biologic', 'device', 'combination') then raise exception 'Unknown product type %', p_type; end if;
  select * into s from studies where id = p_study for update;
  if not found or not can_access_study_id(s.id) then raise exception 'Not found' using errcode = '42501'; end if;
  if not has_org_permission(s.org_id, 'edit_study') then raise exception 'Your role does not allow changing this study' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Give a reason for the change'; end if;
  if s.product_type = p_type then return 0; end if;

  perform set_config('app.study_product_type', 'on', true);
  update studies set product_type = p_type where id = s.id;
  perform set_config('app.study_product_type', 'off', true);

  -- Device-only Reference Model artifacts follow the product type (locked rows are left alone).
  update tmf_config c set is_enabled = v_device
  from taxonomy_artifacts a
  where c.org_id = s.org_id and c.study_id = s.study_id and c.type = 'artifact' and not c.is_locked
    and c.taxonomy_artifact_id = a.id and not a.sponsor_doc and a.device_sponsor_doc and c.is_enabled is distinct from v_device;
  get diagnostics v_changed = row_count;

  insert into audit_trail (user_id, user_email, org_id, action, study_id, field_changed, old_value, new_value)
  values (auth.uid(), coalesce(jwt_email(), 'system'), s.org_id, 'Study product type changed', s.study_id, 'product_type',
          s.product_type, p_type || ': ' || trim(p_reason) ||
          case when v_changed > 0 then format(' (%s device-only artifact(s) %s)', v_changed, case when v_device then 'switched on' else 'switched off' end) else '' end);
  return v_changed;
end;
$$;
revoke all on function set_study_product_type(uuid, text, text) from public, anon;
grant execute on function set_study_product_type(uuid, text, text) to authenticated;

-- generate_placeholders: unchanged from Part 8a except the product-type check (D149).
create or replace function generate_placeholders(p_item plan_template_items, p_study uuid, p_country uuid, p_site uuid,
                                                 p_due date, p_milestone uuid) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_code text;
  v_type text;
  v_have integer;
  v_made integer := 0;
begin
  select study_id, product_type into v_code, v_type from studies where id = p_study;
  if not plan_item_applies(p_item.applies_to, v_type) then
    return 0;   -- the item is for another product type (drug / device)
  end if;
  if not exists (select 1 from tmf_config where study_id = v_code and type = 'artifact' and artifact_num = p_item.artifact_num and is_enabled) then
    return 0;   -- the study does not use this artifact
  end if;
  select count(*) into v_have from placeholders
    where template_item_id = p_item.id and study_id = p_study
      and study_site_id is not distinct from p_site
      and (p_item.level <> 'country' or study_country_id = p_country);
  perform set_config('app.placeholder_match', 'on', true);
  while v_have + v_made < p_item.quantity loop
    insert into placeholders (org_id, study_id, artifact_num, level, study_country_id, study_site_id, instructions,
                              responsible_org, responsible_dept, due_date, source, template_item_id, milestone_id)
    values (p_item.org_id, p_study, p_item.artifact_num, p_item.level, p_country, p_site, p_item.instructions,
            p_item.responsible_org, p_item.responsible_dept, p_due, 'plan', p_item.id, p_milestone);
    v_made := v_made + 1;
  end loop;
  perform set_config('app.placeholder_match', 'off', true);
  return v_made;
end;
$$;

-- Device document-type pack (D150). Returns how many types and plan items were added.
create or replace function install_device_pack(p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := current_org_id();
  v_types integer := 0;
  v_items integer := 0;
  t record;
begin
  if v_org is null then raise exception 'Not found' using errcode = '42501'; end if;
  if not (has_org_permission(v_org, 'invite_users') and has_org_permission(v_org, 'run_quality_checks')) then
    raise exception 'Your role does not allow installing document types and plan items' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Give a reason for the change'; end if;

  for t in select * from (values
    ('IDE Application', '03.01.01', 'US investigational device exemption submitted to FDA. Files under 03.01.01 Regulatory Submission.'),
    ('IDE Approval Letter (FDA)', '03.01.02', 'FDA decision approving the IDE. Files under 03.01.02 Regulatory Authority Decision.'),
    ('IDE Number Notification', '03.01.03', 'IDE number assigned by FDA. Files under 03.01.03, whose definition names "US Device = IDE Number".'),
    ('Competent Authority Notification (EU MDR)', '03.01.01', 'Clinical investigation application or notification to a competent authority. Files under 03.01.01 Regulatory Submission.'),
    ('Competent Authority Decision (EU MDR)', '03.01.02', 'Competent authority decision on the clinical investigation. Files under 03.01.02 Regulatory Authority Decision.'),
    ('CE Certificate / Declaration of Conformity', '06.02.03', 'Certificate or declaration verifying the device''s conformity. Files under 06.02.03 IP Verification Statements.'),
    ('Instructions for Use (IFU)', '06.01.02', 'How the investigational device is handled and used. Files under 06.01.02 IP Instructions for Handling.'),
    ('Device Accountability Log', '06.01.05', 'Allocation of devices to sites and subjects. Files under 06.01.05 IP Accountability Documentation.'),
    ('Device Reconciliation Report', '06.01.05', 'Reconciliation of devices before return to the sponsor. Files under 06.01.05 IP Accountability Documentation.'),
    ('Device Serial Number Allocation', '06.03.01', 'Device serial numbers per subject. Files under 06.03.01, whose definition names device serial numbers.'),
    ('Device Maintenance / Calibration Log', '06.04.03', 'Device maintenance and calibration records. Files under 06.04.03 Maintenance Logs.'),
    ('Explanted Device Return Record', '06.01.10', 'Return of explanted devices to the sponsor. Files under 06.01.10 IP Return Documentation; review this mapping with your QA — safety findings belong in zone 07.')
  ) v(name, artifact_num, description) loop
    if not exists (select 1 from org_document_types where org_id = v_org and status = 'active' and lower(trim(name)) = lower(t.name)) then
      insert into org_document_types (org_id, name, artifact_num, description, created_by, change_reason)
      values (v_org, t.name, t.artifact_num, t.description, auth.uid(), 'Device pack: ' || trim(p_reason));
      v_types := v_types + 1;
    end if;
  end loop;

  for t in select * from (values ('02.01.10', 'study'), ('05.02.19', 'site')) v(artifact_num, level) loop
    if not exists (select 1 from plan_template_items where org_id = v_org and is_active and artifact_num = t.artifact_num and level = t.level and applies_to in ('all', 'device')) then
      insert into plan_template_items (org_id, artifact_num, level, quantity, due_offset_days, applies_to, instructions, change_reason, created_by)
      values (v_org, t.artifact_num, t.level, 1, 30, 'device', 'Device studies (Reference Model device-only artifact).', 'Device pack: ' || trim(p_reason), auth.uid());
      v_items := v_items + 1;
    end if;
  end loop;

  insert into audit_trail (user_id, user_email, org_id, action, field_changed, new_value)
  values (auth.uid(), coalesce(jwt_email(), 'system'), v_org, 'Device document-type pack installed', 'org_document_types',
          format('%s document types, %s plan items: %s', v_types, v_items, trim(p_reason)));
  return jsonb_build_object('document_types', v_types, 'plan_items', v_items);
end;
$$;
revoke all on function install_device_pack(text) from public, anon;
grant execute on function install_device_pack(text) to authenticated;

revoke all on function plan_item_applies(text, text) from public, anon;
grant execute on function plan_item_applies(text, text) to authenticated;
