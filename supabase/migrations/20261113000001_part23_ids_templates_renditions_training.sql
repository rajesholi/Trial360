-- Part 23 — document IDs (IDX-05), title patterns (IDX-06), Document Template Center (STG-06),
-- derived files (DI-04) and the training environment (PLT-05). Plan: docs/part23-plan.md (D71–D75).

------------------------------------------------------------------------------
-- 1. Document ID: sponsor-study-site-artifact-sequence (D71)
------------------------------------------------------------------------------
alter table documents add column if not exists document_number text;

create table if not exists document_number_counters (
  org_id uuid not null references organizations(id),
  prefix text not null,
  last_value integer not null check (last_value >= 1),
  primary key (org_id, prefix)
);
alter table document_number_counters enable row level security;
revoke all on document_number_counters from anon, authenticated;

create or replace function document_number_prefix(p_org uuid, p_study text, p_site uuid, p_country uuid, p_artifact text) returns text
language plpgsql stable security definer set search_path = public as $$
declare
  v_sponsor text;
  v_loc text;
begin
  select upper(left(regexp_replace(coalesce(nullif(trim(code), ''), name, ''), '[^A-Za-z0-9]', '', 'g'), 8)) into v_sponsor
    from organizations where id = p_org;
  if p_site is not null then
    select nullif(regexp_replace(site_number, '\s+', '', 'g'), '') into v_loc from study_sites where id = p_site;
  end if;
  if v_loc is null and p_country is not null then
    select country_code into v_loc from study_countries where id = p_country;
  end if;
  return coalesce(nullif(v_sponsor, ''), 'ORG') || '-' || coalesce(nullif(regexp_replace(coalesce(p_study, ''), '\s+', '', 'g'), ''), 'STUDY')
      || '-' || coalesce(v_loc, 'TMF') || '-' || coalesce(nullif(trim(p_artifact), ''), '00');
end;
$$;
revoke all on function document_number_prefix(uuid, text, uuid, uuid, text) from public, anon, authenticated;

-- Every new document gets the next number for its prefix; nobody can change it afterwards.
create or replace function documents_number() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_prefix text;
  v_n integer;
begin
  if tg_op = 'INSERT' then
    if new.org_id is null then return new; end if;   -- legacy rows with no organisation are not numbered
    v_prefix := document_number_prefix(new.org_id, new.study_id, new.study_site_id, new.study_country_id, new.artifact_num);
    insert into document_number_counters (org_id, prefix, last_value) values (new.org_id, v_prefix, 1)
      on conflict (org_id, prefix) do update set last_value = document_number_counters.last_value + 1
      returning last_value into v_n;
    new.document_number := v_prefix || '-' || lpad(v_n::text, 4, '0');
  elsif new.document_number is distinct from old.document_number
        and coalesce(current_setting('app.document_number', true), '') <> 'on' then
    raise exception 'A document ID cannot be changed' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists documents_zz_number on documents;
create trigger documents_zz_number before insert or update on documents for each row execute function documents_number();

-- The backfill below must not touch "last modified".
create or replace function documents_scope_and_touch() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_study uuid;
begin
  if tg_op = 'UPDATE' and coalesce(current_setting('app.document_number', true), '') = 'on' then
    return new;
  end if;
  if tg_op = 'INSERT'
     or new.study_country_id is distinct from old.study_country_id
     or new.study_site_id is distinct from old.study_site_id then
    if new.study_country_id is not null or new.study_site_id is not null then
      select id into v_study from studies where org_id = new.org_id and study_id = new.study_id
        order by created_at limit 1;
      new.study_country_id := study_scope_country(v_study, new.study_country_id, new.study_site_id);
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

-- Number existing documents in creation order (deleted ones too: they are records). Legacy rows with no
-- organisation (from before organisation isolation) stay unnumbered.
select set_config('app.document_number', 'on', false), set_config('app.study_lifecycle', 'on', false);
with p as (
  select id, org_id, created_at, document_number_prefix(org_id, study_id, study_site_id, study_country_id, artifact_num) as prefix
  from documents where document_number is null and org_id is not null
), n as (
  select p.id, p.org_id, p.prefix,
         coalesce(c.last_value, 0) + row_number() over (partition by p.org_id, p.prefix order by p.created_at, p.id) as seq
  from p left join document_number_counters c on c.org_id = p.org_id and c.prefix = p.prefix
)
update documents d set document_number = n.prefix || '-' || lpad(n.seq::text, 4, '0')
from n where d.id = n.id;
insert into document_number_counters (org_id, prefix, last_value)
select org_id, regexp_replace(document_number, '-[0-9]+$', ''), max((regexp_match(document_number, '-([0-9]+)$'))[1]::integer)
from documents where document_number is not null and org_id is not null
group by 1, 2
on conflict (org_id, prefix) do update set last_value = greatest(document_number_counters.last_value, excluded.last_value);
select set_config('app.document_number', 'off', false), set_config('app.study_lifecycle', 'off', false);

create unique index if not exists documents_number_unique on documents (org_id, document_number) where document_number is not null;

-- Navigator: the ID column shows the document ID.
create or replace view navigator_items with (security_invoker = true) as
 SELECT d.id AS row_id,
    'document'::text AS kind,
    d.id AS document_id,
    d.org_id,
    d.study_id AS study_code,
        CASE
            WHEN (d.status = ANY (ARRAY['Approved'::text, 'Archived'::text])) THEN 'Final'::text
            WHEN (d.file_path IS NULL) THEN 'Incomplete'::text
            ELSE 'Under Revision'::text
        END AS nav_status,
        CASE
            WHEN ((d.status = 'Draft'::text) AND (COALESCE(d.rejection_reason, ''::text) <> ''::text)) THEN 'Returned for rework'::text
            WHEN ((d.file_path IS NULL) AND (d.status <> ALL (ARRAY['Approved'::text, 'Archived'::text]))) THEN 'No file attached'::text
            ELSE COALESCE(d.status, 'Draft'::text)
        END AS current_activity,
    d.artifact_name AS document_type,
    d.artifact_num,
    NULLIF(split_part(d.artifact_num, '.'::text, 1), ''::text) AS zone_num,
        CASE
            WHEN (d.artifact_num ~~ '%.%.%'::text) THEN ((split_part(d.artifact_num, '.'::text, 1) || '.'::text) || split_part(d.artifact_num, '.'::text, 2))
            ELSE NULL::text
        END AS section_num,
    COALESCE(d.document_number, upper("left"((d.id)::text, 8))) AS doc_ref,
    COALESCE(NULLIF(TRIM(BOTH FROM d.custom_file_name), ''::text), d.file_name, d.artifact_name) AS title,
    d.study_country_id,
    sc.country_code,
    d.study_site_id,
    ss.site_number,
    ss.display_name AS site_name,
    NULLIF(d.owner, ''::text) AS owner,
    COALESCE(d.updated_at, (d.created_at AT TIME ZONE 'UTC'::text)) AS last_modified,
        CASE
            WHEN (d.study_site_id IS NOT NULL) THEN 'Site'::text
            WHEN (d.study_country_id IS NOT NULL) THEN 'Country'::text
            ELSE 'Study'::text
        END AS tmf_level,
    d.file_type,
    NULLIF(d.version, ''::text) AS revision,
    (d.file_path IS NOT NULL) AS has_file,
    ((d.status = 'Archived'::text) OR (d.archived_at IS NOT NULL)) AS is_historical,
    NULL::uuid AS placeholder_id,
    NULL::date AS due_date
   FROM ((documents d
     LEFT JOIN study_countries sc ON ((sc.id = d.study_country_id)))
     LEFT JOIN study_sites ss ON ((ss.id = d.study_site_id)))
  WHERE (d.deleted_at IS NULL)
UNION ALL
 SELECT p.id AS row_id,
    'placeholder'::text AS kind,
    NULL::uuid AS document_id,
    p.org_id,
    s.study_id AS study_code,
        CASE
            WHEN (p.due_date < CURRENT_DATE) THEN 'Missing'::text
            ELSE 'Expected'::text
        END AS nav_status,
        CASE
            WHEN (p.due_date < CURRENT_DATE) THEN 'Overdue'::text
            ELSE 'Expected'::text
        END AS current_activity,
    p.artifact_name AS document_type,
    p.artifact_num,
    NULLIF(split_part(p.artifact_num, '.'::text, 1), ''::text) AS zone_num,
        CASE
            WHEN (p.artifact_num ~~ '%.%.%'::text) THEN ((split_part(p.artifact_num, '.'::text, 1) || '.'::text) || split_part(p.artifact_num, '.'::text, 2))
            ELSE NULL::text
        END AS section_num,
    NULL::text AS doc_ref,
    COALESCE(NULLIF(TRIM(BOTH FROM p.title), ''::text), p.artifact_name) AS title,
    p.study_country_id,
    sc.country_code,
    p.study_site_id,
    ss.site_number,
    ss.display_name AS site_name,
    COALESCE(NULLIF(TRIM(BOTH FROM p.responsible_org), ''::text), NULLIF(TRIM(BOTH FROM p.responsible_dept), ''::text)) AS owner,
    COALESCE(p.updated_at, p.created_at) AS last_modified,
    initcap(p.level) AS tmf_level,
    NULL::text AS file_type,
    NULL::text AS revision,
    false AS has_file,
    false AS is_historical,
    p.id AS placeholder_id,
    p.due_date
   FROM (((placeholders p
     JOIN studies s ON ((s.id = p.study_id)))
     LEFT JOIN study_countries sc ON ((sc.id = p.study_country_id)))
     LEFT JOIN study_sites ss ON ((ss.id = p.study_site_id)))
  WHERE (p.status = 'open'::text)
UNION ALL
 SELECT c.id AS row_id,
    'missing'::text AS kind,
    NULL::uuid AS document_id,
    c.org_id,
    c.study_id AS study_code,
    'Missing'::text AS nav_status,
    'Not yet filed'::text AS current_activity,
    c.artifact_name AS document_type,
    c.artifact_num,
    NULLIF(split_part(c.artifact_num, '.'::text, 1), ''::text) AS zone_num,
        CASE
            WHEN (c.artifact_num ~~ '%.%.%'::text) THEN ((split_part(c.artifact_num, '.'::text, 1) || '.'::text) || split_part(c.artifact_num, '.'::text, 2))
            ELSE NULL::text
        END AS section_num,
    NULL::text AS doc_ref,
    c.artifact_name AS title,
    NULL::uuid AS study_country_id,
    NULL::text AS country_code,
    NULL::uuid AS study_site_id,
    NULL::text AS site_number,
    NULL::text AS site_name,
    NULL::text AS owner,
    NULL::timestamp with time zone AS last_modified,
    'Study'::text AS tmf_level,
    NULL::text AS file_type,
    NULL::text AS revision,
    false AS has_file,
    false AS is_historical,
    NULL::uuid AS placeholder_id,
    NULL::date AS due_date
   FROM tmf_config c
  WHERE ((c.type = 'artifact'::text) AND c.is_enabled AND (c.artifact_num IS NOT NULL) AND (NOT (EXISTS ( SELECT 1
           FROM documents d
          WHERE ((d.org_id = c.org_id) AND (d.study_id = c.study_id) AND (d.artifact_num = c.artifact_num) AND (d.deleted_at IS NULL) AND (d.archived_at IS NULL) AND (d.status IS DISTINCT FROM 'Archived'::text))))) AND (NOT (EXISTS ( SELECT 1
           FROM (placeholders p
             JOIN studies s ON ((s.id = p.study_id)))
          WHERE ((s.org_id = c.org_id) AND (s.study_id = c.study_id) AND (p.status <> 'cancelled'::text))))));

------------------------------------------------------------------------------
-- 2. Title patterns (D72)
------------------------------------------------------------------------------
alter table artifact_field_rules add column if not exists title_pattern text
  check (title_pattern is null or length(title_pattern) <= 200);

------------------------------------------------------------------------------
-- 3. Document Template Center (D73)
------------------------------------------------------------------------------
create table if not exists document_templates (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  artifact_num text not null check (artifact_num ~ '^[0-9]{2}(\.[0-9]{2}){0,2}$'),
  name text not null check (length(trim(name)) between 1 and 200),
  description text check (description is null or length(description) <= 1000),
  version_label text check (version_label is null or length(version_label) <= 50),
  file_path text not null,
  file_name text not null check (length(trim(file_name)) > 0),
  file_type text,
  file_size_bytes bigint not null check (file_size_bytes >= 0),
  file_hash text not null check (file_hash ~ '^[0-9a-f]{64}$'),
  status text not null default 'active' check (status in ('active', 'retired')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz,
  updated_by uuid,
  row_version integer not null default 1,
  change_reason text
);
create index if not exists document_templates_org on document_templates (org_id, artifact_num) where status = 'active';
alter table document_templates enable row level security;
revoke delete, truncate on document_templates from anon, authenticated;
revoke all on document_templates from anon;
drop policy if exists "templates read" on document_templates;
create policy "templates read" on document_templates for select to authenticated using (org_id = current_org_id());
drop policy if exists "templates insert" on document_templates;
create policy "templates insert" on document_templates for insert to authenticated
  with check (org_id = current_org_id() and user_has_permission('invite_users'));
drop policy if exists "templates update" on document_templates;
create policy "templates update" on document_templates for update to authenticated
  using (org_id = current_org_id() and user_has_permission('invite_users')) with check (org_id = current_org_id());
drop trigger if exists document_templates_before_insert on document_templates;
create trigger document_templates_before_insert before insert on document_templates for each row execute function structure_before_insert();
drop trigger if exists document_templates_before_update on document_templates;
create trigger document_templates_before_update before update on document_templates for each row execute function structure_before_update();
drop trigger if exists document_templates_audit on document_templates;
create trigger document_templates_audit after insert or update on document_templates for each row execute function structure_audit();

-- A template's file never changes (a new file is a new template); the file must sit in the organisation's template folder.
create or replace function document_templates_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.file_path not like new.org_id::text || '/templates/' || new.file_hash || '.%' then
      raise exception 'Template files are stored at <organisation>/templates/<sha256>.<extension>';
    end if;
    if lower(new.file_name) !~ '\.(pdf|docx|xlsx|pptx)$' then
      raise exception 'Templates must be PDF, Word (.docx), Excel (.xlsx) or PowerPoint (.pptx) files';
    end if;
    return new;
  end if;
  if (new.file_path, new.file_name, new.file_type, new.file_size_bytes, new.file_hash, new.artifact_num)
     is distinct from (old.file_path, old.file_name, old.file_type, old.file_size_bytes, old.file_hash, old.artifact_num) then
    raise exception 'A template''s file and artifact cannot be changed; add a new template and retire this one';
  end if;
  return new;
end;
$$;
drop trigger if exists document_templates_a_guard on document_templates;
create trigger document_templates_a_guard before insert or update on document_templates for each row execute function document_templates_guard();

-- Intake items made from a template.
alter table intake_items add column if not exists template_id uuid references document_templates(id);
alter table intake_items drop constraint if exists intake_items_source_check;
alter table intake_items add constraint intake_items_source_check check (source in ('upload', 'email', 'signpost', 'template'));

create or replace function intake_source_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;
  if tg_op = 'INSERT' then
    if coalesce(current_setting('app.intake_template', true), '') = 'on' then
      new.source := 'template';
    else
      new.source := 'upload'; new.template_id := null;
    end if;
    new.email_from := null; new.email_subject := null; new.email_received_at := null;
  elsif (new.source, new.email_from, new.email_subject, new.email_received_at, new.template_id)
        is distinct from (old.source, old.email_from, old.email_subject, old.email_received_at, old.template_id) then
    raise exception 'The source of an intake item cannot be changed';
  end if;
  return new;
end;
$$;

-- The server has stored a stamped copy of the template at <org>/<study>/<sha256>.<ext>; this registers it as
-- an intake item for the study (unverified until the server re-hashes the stored file).
drop function if exists add_intake_from_template(uuid, uuid, text, text, bigint, text, text);
create or replace function add_intake_from_template(p_study uuid, p_template uuid, p_file_path text, p_file_name text,
  p_file_size bigint, p_file_hash text, p_title text, p_country uuid default null, p_site uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  s studies;
  t document_templates;
  v_id uuid;
begin
  select * into s from studies where id = p_study;
  if not found or not can_access_study_id(s.id) then raise exception 'Not found' using errcode = '42501'; end if;
  if not has_org_permission(s.org_id, 'upload_document') then
    raise exception 'Your role does not allow adding documents' using errcode = '42501';
  end if;
  select * into t from document_templates where id = p_template and org_id = s.org_id;
  if not found then raise exception 'Template not found' using errcode = '42501'; end if;
  if t.status <> 'active' then raise exception 'This template is retired'; end if;
  if p_file_path not like s.org_id::text || '/' || s.study_id || '/' || lower(p_file_hash) || '.%' then
    raise exception 'Files must be stored at <organisation>/<study>/<sha256>.<extension>';
  end if;
  perform set_config('app.intake_template', 'on', true);
  insert into intake_items (study_id, file_path, file_name, file_type, file_size_bytes, file_hash, artifact_num, title, version_label, template_id,
                            study_country_id, study_site_id)
  values (s.id, p_file_path, p_file_name, t.file_type, p_file_size, lower(p_file_hash), t.artifact_num,
          nullif(trim(coalesce(p_title, '')), ''), t.version_label, t.id, p_country, p_site)
  returning id into v_id;
  perform set_config('app.intake_template', 'off', true);
  return v_id;
end;
$$;
revoke all on function add_intake_from_template(uuid, uuid, text, text, bigint, text, text, uuid, uuid) from public, anon;
grant execute on function add_intake_from_template(uuid, uuid, text, text, bigint, text, text, uuid, uuid) to authenticated;

------------------------------------------------------------------------------
-- 4. Derived files (D74)
------------------------------------------------------------------------------
create table if not exists document_renditions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  document_id uuid not null references documents(id),
  source_hash text not null check (source_hash ~ '^[0-9a-f]{64}$'),
  kind text not null check (kind in ('pdf_rendition', 'ocr_text')),
  status text not null check (status in ('done', 'unsupported', 'failed', 'skipped')),
  file_path text,
  file_hash text check (file_hash is null or file_hash ~ '^[0-9a-f]{64}$'),
  file_size_bytes bigint,
  pages integer,
  generator text not null,
  detail text check (detail is null or length(detail) <= 2000),
  created_at timestamptz not null default now(),
  unique (document_id, source_hash, kind),
  check (status <> 'done' or file_path is not null)
);
alter table document_renditions enable row level security;
revoke insert, update, delete, truncate on document_renditions from anon, authenticated;
drop policy if exists "renditions readable with the document" on document_renditions;
create policy "renditions readable with the document" on document_renditions for select to authenticated
  using (exists (select 1 from documents d where d.id = document_id));

-- OCR text feeds full-text search.
alter table document_text drop constraint if exists document_text_status_check;
alter table document_text add constraint document_text_status_check check (status in ('indexed', 'no_text', 'unsupported', 'failed', 'ocr'));

alter table ai_settings drop constraint if exists ai_settings_feature_check;
alter table ai_settings add constraint ai_settings_feature_check
  check (feature in ('classification', 'metadata_extraction', 'pre_qc_checks', 'duplicate_detection', 'summary', 'ocr'));

------------------------------------------------------------------------------
-- 5. Training environment (D75)
------------------------------------------------------------------------------
alter table studies add column if not exists is_training boolean not null default false;
alter table user_roles add column if not exists training_only boolean not null default false;

-- Training-only users reach training studies only (checked before the administrator shortcut).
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

  if v_role in ('System Administrator','Sponsor Admin','TMF Lead') then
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

-- Studies made by training-only users are training studies; the flag changes only through set_study_training().
create or replace function studies_training_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;
  if tg_op = 'INSERT' then
    if exists (select 1 from user_roles where user_id = auth.uid() and org_id = new.org_id and is_active and training_only) then
      new.is_training := true;
    end if;
  elsif new.is_training is distinct from old.is_training and coalesce(current_setting('app.study_training', true), '') <> 'on' then
    raise exception 'Use "Training study" in the study settings to change this' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists studies_training_guard on studies;
create trigger studies_training_guard before insert or update on studies for each row execute function studies_training_guard();

create or replace function set_study_training(p_study uuid, p_training boolean, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  s studies;
begin
  select * into s from studies where id = p_study for update;
  if not found or not can_access_study_id(s.id) then raise exception 'Not found' using errcode = '42501'; end if;
  if not has_org_permission(s.org_id, 'edit_study') then raise exception 'Your role does not allow changing this study' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) = 0 then raise exception 'Give a reason for the change'; end if;
  if s.is_training = p_training then return; end if;
  if not p_training and exists (select 1 from user_roles where user_id = auth.uid() and org_id = s.org_id and is_active and training_only) then
    raise exception 'Training users cannot make a production study';
  end if;
  if exists (select 1 from documents where org_id = s.org_id and study_id = s.study_id)
     or exists (select 1 from intake_items where study_id = s.id) then
    raise exception 'A study with documents cannot change between training and production';
  end if;
  perform set_config('app.study_training', 'on', true);
  update studies set is_training = p_training where id = s.id;
  perform set_config('app.study_training', 'off', true);
  insert into audit_trail (user_id, user_email, org_id, action, study_id, field_changed, old_value, new_value)
  values (auth.uid(), coalesce(jwt_email(), 'system'), s.org_id, 'Study environment changed', s.study_id, 'is_training',
          case when s.is_training then 'Training' else 'Production' end,
          case when p_training then 'Training' else 'Production' end || ': ' || trim(p_reason));
end;
$$;
revoke all on function set_study_training(uuid, boolean, text) from public, anon;
grant execute on function set_study_training(uuid, boolean, text) to authenticated;

-- A user's training flag changes only through set_user_training() (administrators, never their own).
create or replace function user_roles_training_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.uid() is null or coalesce(current_setting('app.user_training', true), '') = 'on' then return new; end if;
  if tg_op = 'INSERT' then
    new.training_only := false;
  elsif new.training_only is distinct from old.training_only then
    raise exception 'Use "Training only" in Users to change this' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists user_roles_training_guard on user_roles;
create trigger user_roles_training_guard before insert or update on user_roles for each row execute function user_roles_training_guard();

create or replace function set_user_training(p_user uuid, p_training boolean, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  r user_roles;
begin
  select * into r from user_roles where user_id = p_user and org_id = current_org_id() for update;
  if not found then raise exception 'Not found' using errcode = '42501'; end if;
  if not has_org_permission(r.org_id, 'invite_users') then raise exception 'Only administrators can change this' using errcode = '42501'; end if;
  if p_user = auth.uid() then raise exception 'You cannot change your own environment'; end if;
  if length(trim(coalesce(p_reason, ''))) = 0 then raise exception 'Give a reason for the change'; end if;
  if r.training_only = p_training then return; end if;
  perform set_config('app.user_training', 'on', true);
  update user_roles set training_only = p_training where id = r.id;
  perform set_config('app.user_training', 'off', true);
  insert into audit_trail (user_id, user_email, org_id, action, field_changed, old_value, new_value)
  values (auth.uid(), coalesce(jwt_email(), 'system'), r.org_id, 'User environment changed', 'user_roles:' || coalesce(r.email, r.user_id::text),
          case when r.training_only then 'Training only' else 'Production' end,
          case when p_training then 'Training only' else 'Production' end || ': ' || trim(p_reason));
end;
$$;
revoke all on function set_user_training(uuid, boolean, text) from public, anon;
grant execute on function set_user_training(uuid, boolean, text) to authenticated;

-- The access audit leaves the training flag to set_user_training(), which records the reason.
create or replace function access_audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  r jsonb := to_jsonb(coalesce(new, old));
  o jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  n jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  v_org uuid := coalesce(nullif(r ->> 'org_id', ''), nullif(r ->> 'organization_id', ''))::uuid;
  v_who text;
  v_action text;
  v_old text;
  v_new text;
  v_uid uuid := auth.uid();
  v_study text := r ->> 'study_id';
begin
  if v_org is null then return null; end if;
  if tg_op = 'UPDATE' and (o - array['notifications_enabled', 'training_only']) = (n - array['notifications_enabled', 'training_only']) then return null; end if;
  -- The audit chain only accepts rows from members of the organisation. When a signed-in user
  -- removes or deactivates their own last membership, they are no longer a member at this point;
  -- that one case cannot be chained and is skipped (it is still visible in the table itself).
  if v_uid is not null and not exists (select 1 from user_roles where user_id = v_uid and org_id = v_org and is_active) then
    return null;
  end if;

  v_who := coalesce(nullif(r ->> 'email', ''), (select email from user_roles where user_id = (r ->> 'user_id')::uuid and org_id = v_org limit 1), r ->> 'user_id');
  if tg_table_name = 'user_roles' then
    v_action := case tg_op when 'INSERT' then 'User role added' when 'DELETE' then 'User role removed'
      else case when (o ->> 'is_active') is distinct from (n ->> 'is_active') then
        case when (n ->> 'is_active')::boolean then 'User reactivated' else 'User deactivated' end else 'User role changed' end end;
    v_old := case when o is not null then format('%s%s; upload/download %s; download %s; delete %s', o ->> 'role', case when (o ->> 'is_active')::boolean then '' else ' (inactive)' end,
      o ->> 'can_upload_download', o ->> 'can_download', o ->> 'can_delete') end;
    v_new := case when n is not null then format('%s%s; upload/download %s; download %s; delete %s', n ->> 'role', case when (n ->> 'is_active')::boolean then '' else ' (inactive)' end,
      n ->> 'can_upload_download', n ->> 'can_download', n ->> 'can_delete') end;
  elsif tg_table_name = 'study_members' then
    v_action := case tg_op when 'INSERT' then 'Study member added' when 'DELETE' then 'Study member removed'
      else case when (n ->> 'is_active')::boolean then 'Study member changed' else 'Study member deactivated' end end;
    v_old := case when o is not null then format('%s%s', o ->> 'role', case when (o ->> 'is_active')::boolean then '' else ' (inactive)' end) end;
    v_new := case when n is not null then format('%s%s', n ->> 'role', case when (n ->> 'is_active')::boolean then '' else ' (inactive)' end) end;
  else
    v_action := case tg_op when 'INSERT' then 'Study access granted' when 'DELETE' then 'Study access removed'
      else case when (n ->> 'is_active')::boolean then 'Study access granted' else 'Study access revoked' end end;
    v_old := case when o is not null then case when (o ->> 'is_active')::boolean then 'access' else 'no access' end end;
    v_new := case when n is not null then case when (n ->> 'is_active')::boolean then 'access' else 'no access' end end;
  end if;

  insert into audit_trail (user_id, user_email, org_id, action, study_id, field_changed, old_value, new_value)
  values (v_uid, coalesce(auth.jwt() ->> 'email', 'system'), v_org, v_action, v_study, tg_table_name || ':' || v_who, v_old, v_new);
  return null;
end;
$$;

-- Banner: training studies say so.
create or replace function study_banner_state(p_study uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  s studies;
  v_insp jsonb;
begin
  select * into s from studies where id = p_study;
  if not found or not can_access_study_id(s.id) then return null; end if;
  select jsonb_build_object('inspector_org', i.inspector_org, 'starts_at', i.starts_at, 'ends_at', i.ends_at) into v_insp
  from inspection_sessions i
  where i.study_id = s.id and i.revoked_at is null and i.starts_at <= now() and i.ends_at > now()
  order by i.ends_at limit 1;
  return jsonb_build_object(
    'lifecycle_status', s.lifecycle_status,
    'read_only', s.closed_at is not null,
    'closed_at', s.closed_at,
    'archived_at', s.archived_at,
    'training', s.is_training,
    'inspection', v_insp);
end;
$$;

-- Inspectors never see a training study.
create or replace function create_inspection_session(p jsonb, p_token_hash text, p_code_hash text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_study studies;
  v_id uuid;
  v_starts timestamptz := coalesce((p ->> 'starts_at')::timestamptz, now());
begin
  select * into v_study from studies where id = (p ->> 'study_id')::uuid;
  if not found or not can_access_study_id(v_study.id) then raise exception 'Not found' using errcode = '42501'; end if;
  if not has_org_permission(v_study.org_id, 'invite_users') then
    raise exception 'Your role does not allow creating inspection sessions' using errcode = '42501';
  end if;
  if v_study.is_training then raise exception 'Inspection sessions cannot be opened on a training study'; end if;
  if (p ->> 'ends_at')::timestamptz <= now() then raise exception 'The session must end in the future'; end if;
  -- Scope ids must belong to this study.
  if exists (select 1 from jsonb_array_elements_text(coalesce(p -> 'scope_countries', '[]')) c
             where not exists (select 1 from study_countries sc where sc.id = c::uuid and sc.study_id = v_study.id)) then
    raise exception 'A selected country is not part of this study';
  end if;
  if exists (select 1 from jsonb_array_elements_text(coalesce(p -> 'scope_sites', '[]')) s
             where not exists (select 1 from study_sites ss where ss.id = s::uuid and ss.study_id = v_study.id)) then
    raise exception 'A selected site is not part of this study';
  end if;

  insert into inspection_sessions (study_id, inspector_name, inspector_email, inspector_org, purpose, starts_at, ends_at,
    scope_countries, scope_sites, scope_nodes, scope_statuses, include_versions, include_audit, download_mode)
  values (v_study.id, trim(p ->> 'inspector_name'), nullif(trim(coalesce(p ->> 'inspector_email', '')), ''), trim(p ->> 'inspector_org'),
    trim(p ->> 'purpose'), v_starts, (p ->> 'ends_at')::timestamptz,
    coalesce(array(select jsonb_array_elements_text(p -> 'scope_countries'))::uuid[], '{}'),
    coalesce(array(select jsonb_array_elements_text(p -> 'scope_sites'))::uuid[], '{}'),
    coalesce(array(select jsonb_array_elements_text(p -> 'scope_nodes')), '{}'),
    coalesce(nullif(array(select jsonb_array_elements_text(p -> 'scope_statuses')), '{}'), '{Approved}'),
    coalesce((p ->> 'include_versions')::boolean, false), coalesce((p ->> 'include_audit')::boolean, false),
    coalesce(p ->> 'download_mode', 'view_only'))
  returning id into v_id;
  insert into inspection_session_secrets (session_id, token_hash, code_hash) values (v_id, lower(p_token_hash), lower(p_code_hash));
  return v_id;
end;
$$;
