-- Part 24 — more indexing fields and the timeline step (IDX-04, IDX-07), idle sign-out (PLT-06), Super User and
-- Trial Administrator roles (USR-02, USR-03). Plan: docs/part24-plan.md (D76–D83).

------------------------------------------------------------------------------
-- 1. Indexing fields (D76) and timeline (D77)
------------------------------------------------------------------------------
alter table intake_items add column if not exists author text check (author is null or length(author) <= 200);
alter table intake_items add column if not exists received_date date;
alter table intake_items add column if not exists received_as_certified_copy boolean not null default false;
alter table intake_items add column if not exists expiry_date date;
alter table intake_items add column if not exists milestone_id uuid references milestones(id);
alter table intake_items drop constraint if exists intake_items_notes_length;
alter table intake_items add constraint intake_items_notes_length check (notes is null or length(notes) <= 64000);

alter table documents add column if not exists author text check (author is null or length(author) <= 200);
alter table documents add column if not exists received_date date;
alter table documents add column if not exists received_as_certified_copy boolean not null default false;
alter table documents add column if not exists milestone_id uuid references milestones(id);

-- The milestone must be one of the item's own study.
create or replace function intake_items_milestone_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.milestone_id is not null and (tg_op = 'INSERT' or new.milestone_id is distinct from old.milestone_id)
     and not exists (select 1 from milestones m where m.id = new.milestone_id and m.study_id = new.study_id) then
    raise exception 'Choose a milestone of this study';
  end if;
  return new;
end;
$$;
drop trigger if exists intake_items_d_milestone on intake_items;
create trigger intake_items_d_milestone before insert or update on intake_items for each row execute function intake_items_milestone_guard();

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
    author, received_date, received_as_certified_copy, milestone_id
  ) values (
    v_code, auth.uid(), r.org_id, v_art.artifact_num, v_art.artifact_name, v_art.zone_num,
    coalesce(r.version_label, ''), 'Draft', coalesce(r.owner, ''),
    coalesce(r.effective_date::text, ''), r.expiry_date::text, r.file_path, r.file_name, r.file_type, r.file_size_bytes,
    r.file_size_bytes, r.file_hash, coalesce(nullif(trim(r.title), ''), r.file_name), coalesce(r.notes, ''),
    r.study_country_id, r.study_site_id, r.custom_metadata,
    nullif(trim(coalesce(r.author, '')), ''), r.received_date, r.received_as_certified_copy, r.milestone_id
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

-- Final documents freeze the new fields too; metadata snapshots include them (Pillar 3).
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
          new.author, new.received_date, new.received_as_certified_copy, new.milestone_id)
         is distinct from
         (old.artifact_num, old.custom_file_name, old.version, old.owner, old.effective_date, old.expiry_date, old.study_country_id, old.study_site_id, old.custom_metadata,
          old.author, old.received_date, old.received_as_certified_copy, old.milestone_id) then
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
      new.author, new.received_date, new.received_as_certified_copy, new.milestone_id)
     is not distinct from
     (old.artifact_num, old.artifact_name, old.custom_file_name, old.version, old.owner, old.effective_date,
      old.expiry_date, old.study_country_id, old.study_site_id, old.zone, old.custom_metadata,
      old.author, old.received_date, old.received_as_certified_copy, old.milestone_id) then
    return new;
  end if;
  select coalesce(max(version_no), 0) + 1 into v_next from document_metadata_versions where document_id = old.id;
  insert into document_metadata_versions (document_id, org_id, study_id, version_no, snapshot, change_reason, changed_by_id, changed_by_email, changed_at)
  values (old.id, old.org_id, old.study_id, v_next,
          jsonb_build_object('artifact_num', old.artifact_num, 'artifact_name', old.artifact_name, 'zone', old.zone, 'status', old.status,
            'version', old.version, 'owner', old.owner, 'effective_date', old.effective_date, 'expiry_date', old.expiry_date,
            'custom_file_name', old.custom_file_name, 'study_country_id', old.study_country_id, 'study_site_id', old.study_site_id,
            'custom_metadata', old.custom_metadata, 'author', old.author, 'received_date', old.received_date,
            'received_as_certified_copy', old.received_as_certified_copy, 'milestone_id', old.milestone_id),
          coalesce(nullif(current_setting('app.change_reason', true), ''), 'Metadata changed'),
          auth.uid(), jwt_email(), now());
  return new;
end;
$$;

------------------------------------------------------------------------------
-- 2. Idle sign-out (D80)
------------------------------------------------------------------------------
alter table org_security_settings add column if not exists idle_timeout_minutes integer
  check (idle_timeout_minutes is null or idle_timeout_minutes between 5 and 480);

------------------------------------------------------------------------------
-- 3. Super User and Trial Administrator (D82)
------------------------------------------------------------------------------
alter table user_roles drop constraint if exists user_roles_role_check;
alter table user_roles drop constraint if exists valid_role;
alter table user_roles add constraint valid_role check (role in (
  'System Administrator', 'Sponsor Admin', 'TMF Lead', 'Clinical Trial Manager', 'Clinical Trial Associate', 'CRA', 'Regulatory',
  'Quality Assurance', 'Medical Monitor', 'Site Coordinator', 'Investigator', 'Auditor', 'Inspector', 'Super User', 'Trial Administrator'));

insert into role_permissions (role, permission)
select r, p from (values
  ('Super User', 'view_document'), ('Super User', 'view_study'), ('Super User', 'view_audit_trail'),
  ('Super User', 'view_gap_analysis'), ('Super User', 'view_portfolio'),
  ('Trial Administrator', 'upload_document'), ('Trial Administrator', 'submit_document'), ('Trial Administrator', 'view_document'),
  ('Trial Administrator', 'edit_study'), ('Trial Administrator', 'view_study'), ('Trial Administrator', 'manage_directory'),
  ('Trial Administrator', 'view_audit_trail'), ('Trial Administrator', 'view_gap_analysis'), ('Trial Administrator', 'run_quality_checks')
) v(r, p)
where not exists (select 1 from role_permissions rp where rp.role = v.r and rp.permission = v.p);

-- Super Users see every study of the organisation (read-only: they hold no write permission). Training-only still wins.
create or replace function can_access_study(p_user_id uuid, p_study_id text, p_org_id uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  v_role text;
  v_training boolean;
begin
  select role, training_only into v_role, v_training from user_roles
  where user_id = p_user_id and org_id = p_org_id and is_active = true
  limit 1;

  if v_role is null then
    return false;
  end if;

  if v_training and not exists (select 1 from studies s where s.org_id = p_org_id and s.study_id = p_study_id and s.is_training) then
    return false;
  end if;

  if v_role in ('System Administrator','Sponsor Admin','TMF Lead','Super User') then
    return true;
  end if;

  return exists (
    select 1 from study_access_grants g
    where g.user_id = p_user_id
      and g.study_id = p_study_id
      and g.org_id = p_org_id
      and g.is_active = true
  ) or exists (
    select 1 from study_members m
    where m.user_id::text = p_user_id::text
      and m.study_id::text = p_study_id
      and m.org_id::text = p_org_id::text
      and coalesce(m.is_active, true)
      and (m.expires_at is null or m.expires_at > now())
  );
end;
$$;
