-- Part 27 — small "Must" gaps from the reviewed traceability. Plan: docs/part27-plan.md (D96–D105).

------------------------------------------------------------------------------
-- 1. Trial Administrator as in the Baseline (D96, USR-03): reads documents, deletes and decides deletion requests;
--    no longer uploads or submits. Configuration change under change control; no user held the role.
------------------------------------------------------------------------------
delete from role_permissions where role = 'Trial Administrator' and permission in ('upload_document', 'submit_document');
insert into role_permissions (role, permission)
select 'Trial Administrator', 'delete_document'
where not exists (select 1 from role_permissions where role = 'Trial Administrator' and permission = 'delete_document');

------------------------------------------------------------------------------
-- 2. In-app notifications (D98) and overdue-task notices (D97)
------------------------------------------------------------------------------
create table if not exists user_notifications (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  user_id uuid not null,
  kind text not null check (kind in ('task_overdue', 'export_ready', 'export_failed')),
  title text not null check (length(title) between 1 and 300),
  body text check (body is null or length(body) <= 2000),
  study_id uuid references studies(id),
  document_id uuid references documents(id),
  task_id uuid references document_tasks(id),
  panel text check (panel is null or panel ~ '^[a-z]{2,30}$'),
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists user_notifications_user on user_notifications (user_id, created_at desc);
alter table user_notifications enable row level security;
revoke all on user_notifications from anon, authenticated;
grant select on user_notifications to authenticated;
grant update (read_at) on user_notifications to authenticated;
drop policy if exists "own notifications" on user_notifications;
create policy "own notifications" on user_notifications for select to authenticated using (user_id = auth.uid() and org_id = current_org_id());
drop policy if exists "mark own read" on user_notifications;
create policy "mark own read" on user_notifications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Read time is the server's; a notice cannot be marked unread again.
create or replace function user_notifications_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if old.read_at is not null then new.read_at := old.read_at; elsif new.read_at is not null then new.read_at := now(); end if;
  return new;
end;
$$;
drop trigger if exists user_notifications_guard on user_notifications;
create trigger user_notifications_guard before update on user_notifications for each row execute function user_notifications_guard();

alter table document_tasks add column if not exists overdue_notified_at timestamptz;
alter table user_roles add column if not exists display_name text check (display_name is null or length(display_name) <= 100);

-- Who should hear about an overdue task: active members who can work it and can see its document.
create or replace function task_overdue_recipients(p_task uuid) returns table (user_id uuid, email text, name text)
language sql stable security definer set search_path = public as $$
  select ur.user_id, ur.email, coalesce(nullif(trim(ur.display_name), ''), nullif(trim(ur.full_name), ''), ur.email)
  from document_tasks t
  join user_roles ur on ur.org_id = t.org_id and ur.is_active and coalesce(ur.notifications_enabled, true)
  join role_permissions rp on rp.role = ur.role and rp.permission = case when t.task_type = 'collaboration' then 'upload_document' else 'approve_document' end
  where t.id = p_task
    and (t.assignee_user is null or t.assignee_user = ur.user_id)
    and (t.assignee_role is null or t.assignee_role = ur.role)
    and document_visible_to(ur.user_id, t.document_id);
$$;
revoke all on function task_overdue_recipients(uuid) from public, anon, authenticated;

------------------------------------------------------------------------------
-- 3. Display name (D99, USR-01) and study product / sponsor code (D100, STU-01)
------------------------------------------------------------------------------
alter table studies add column if not exists product_name text check (product_name is null or length(product_name) <= 200);
alter table studies add column if not exists sponsor_code text check (sponsor_code is null or sponsor_code ~ '^[A-Za-z0-9-]{1,30}$');

------------------------------------------------------------------------------
-- 4. Navigator: Links column (D101, NAV-05)
------------------------------------------------------------------------------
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
    NULL::date AS due_date,
    (SELECT count(*)::integer FROM document_links l WHERE l.removed_at IS NULL AND (l.from_document_id = d.id OR l.to_document_id = d.id)) AS link_count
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
    p.due_date,
    0 AS link_count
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
    NULL::date AS due_date,
    0 AS link_count
   FROM tmf_config c
  WHERE ((c.type = 'artifact'::text) AND c.is_enabled AND (c.artifact_num IS NOT NULL) AND (NOT (EXISTS ( SELECT 1
           FROM documents d
          WHERE ((d.org_id = c.org_id) AND (d.study_id = c.study_id) AND (d.artifact_num = c.artifact_num) AND (d.deleted_at IS NULL) AND (d.archived_at IS NULL) AND (d.status IS DISTINCT FROM 'Archived'::text))))) AND (NOT (EXISTS ( SELECT 1
           FROM (placeholders p
             JOIN studies s ON ((s.id = p.study_id)))
          WHERE ((s.org_id = c.org_id) AND (s.study_id = c.study_id) AND (p.status <> 'cancelled'::text))))));

------------------------------------------------------------------------------
-- 5. Designated certifiers per study (D102, CCP-02)
------------------------------------------------------------------------------
alter table studies add column if not exists certify_designated_only boolean not null default false;
create table if not exists study_certifiers (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  study_id uuid not null references studies(id),
  user_id uuid not null,
  removed_at timestamptz,
  removed_by uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz,
  updated_by uuid,
  row_version integer not null default 1,
  change_reason text
);
create unique index if not exists study_certifiers_active on study_certifiers (study_id, user_id) where removed_at is null;
alter table study_certifiers enable row level security;
revoke delete, truncate on study_certifiers from anon, authenticated;
revoke all on study_certifiers from anon;
drop policy if exists "certifiers read" on study_certifiers;
create policy "certifiers read" on study_certifiers for select to authenticated using (org_id = current_org_id() and can_access_study_id(study_id));
drop policy if exists "certifiers add" on study_certifiers;
create policy "certifiers add" on study_certifiers for insert to authenticated
  with check (has_org_permission(org_id, 'edit_study') and can_access_study_id(study_id));
drop policy if exists "certifiers change" on study_certifiers;
create policy "certifiers change" on study_certifiers for update to authenticated
  using (has_org_permission(org_id, 'edit_study') and can_access_study_id(study_id)) with check (has_org_permission(org_id, 'edit_study'));
drop trigger if exists study_certifiers_before_insert on study_certifiers;
create trigger study_certifiers_before_insert before insert on study_certifiers for each row execute function structure_before_insert();
drop trigger if exists study_certifiers_before_update on study_certifiers;
create trigger study_certifiers_before_update before update on study_certifiers for each row execute function structure_before_update();
drop trigger if exists study_certifiers_audit on study_certifiers;
create trigger study_certifiers_audit after insert or update on study_certifiers for each row execute function structure_audit();

create or replace function study_certifiers_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if not exists (select 1 from user_roles ur join studies s on s.org_id = ur.org_id
                   where ur.user_id = new.user_id and ur.is_active and s.id = new.study_id) then
      raise exception 'Choose a member of your organisation';
    end if;
    new.removed_at := null; new.removed_by := null;
  else
    if new.user_id is distinct from old.user_id then raise exception 'Add a new certifier instead'; end if;
    if old.removed_at is not null and new.removed_at is distinct from old.removed_at then raise exception 'This certifier was already removed'; end if;
    if new.removed_at is not null and old.removed_at is null then new.removed_at := now(); new.removed_by := auth.uid(); end if;
  end if;
  return new;
end;
$$;
drop trigger if exists study_certifiers_a_guard on study_certifiers;
create trigger study_certifiers_a_guard before insert or update on study_certifiers for each row execute function study_certifiers_guard();

-- The study switch: only designated certifiers may certify (set with a reason; audited).
create or replace function set_certify_designated_only(p_study uuid, p_on boolean, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  s studies;
begin
  select * into s from studies where id = p_study for update;
  if not found or not can_access_study_id(s.id) then raise exception 'Not found' using errcode = '42501'; end if;
  if not has_org_permission(s.org_id, 'edit_study') then raise exception 'Your role does not allow changing this study' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Give a reason for the change'; end if;
  if s.certify_designated_only = p_on then return; end if;
  if p_on and not exists (select 1 from study_certifiers where study_id = s.id and removed_at is null) then
    raise exception 'Add at least one designated certifier first';
  end if;
  update studies set certify_designated_only = p_on where id = s.id;
  insert into audit_trail (user_id, user_email, org_id, action, study_id, field_changed, old_value, new_value)
  values (auth.uid(), coalesce(jwt_email(), 'system'), s.org_id, 'Certification policy changed', s.study_id, 'certify_designated_only',
          case when s.certify_designated_only then 'designated certifiers only' else 'owner or approver' end,
          case when p_on then 'designated certifiers only' else 'owner or approver' end || ': ' || trim(p_reason));
end;
$$;
revoke all on function set_certify_designated_only(uuid, boolean, text) from public, anon;
grant execute on function set_certify_designated_only(uuid, boolean, text) to authenticated;

create or replace function certify_document(p_document uuid, p_method text, p_source_description text, p_source_location text, p_source_hash text, p_checks jsonb, p_reauth uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  d documents;
  s studies;
  v document_file_versions;
  v_signer user_roles;
  v_email text;
  v_sig uuid;
  v_id uuid;
  k text;
begin
  select * into d from documents where id = p_document and deleted_at is null;
  if not found then raise exception 'Not found' using errcode = '42501'; end if;
  select * into s from studies where org_id = d.org_id and study_id = d.study_id order by created_at limit 1;
  if s.id is null or not can_access_study_id(s.id)
     or not exists (select 1 from user_roles where user_id = auth.uid() and org_id = d.org_id and is_active) then
    raise exception 'Not found' using errcode = '42501';
  end if;
  -- Who may certify (CCP-02, Part 27): designated certifiers of the study; when the study does not require them,
  -- also the document's owner or a role that may approve documents.
  if s.certify_designated_only then
    if not exists (select 1 from study_certifiers c where c.study_id = s.id and c.user_id = auth.uid() and c.removed_at is null) then
      raise exception 'Only the designated certifiers of this study may certify copies' using errcode = '42501';
    end if;
  elsif d.user_id is distinct from auth.uid() and not has_org_permission(d.org_id, 'approve_document')
        and not exists (select 1 from study_certifiers c where c.study_id = s.id and c.user_id = auth.uid() and c.removed_at is null) then
    raise exception 'Only the document owner, an approver or a designated certifier may certify copies' using errcode = '42501';
  end if;
  if p_method not in ('paper_scan', 'electronic_conversion', 'electronic_duplicate') then raise exception 'Choose how the copy was made'; end if;
  if length(trim(coalesce(p_source_description, ''))) < 3 then raise exception 'Describe the original (source) document'; end if;
  foreach k in array array['page_count', 'legible', 'complete', 'unaltered'] loop
    if coalesce((p_checks ->> k)::boolean, false) is not true then
      raise exception 'Confirm every verification before certifying (%)', replace(k, '_', ' ');
    end if;
  end loop;
  select * into v from document_file_versions where document_id = d.id order by version_no desc limit 1;
  if not found or d.file_path is null then raise exception 'This document has no file to certify'; end if;
  if p_method = 'electronic_duplicate' and (p_source_hash is null or lower(p_source_hash) <> lower(coalesce(v.file_hash, ''))) then
    raise exception 'An electronic duplicate must have the same SHA-256 as its source';
  end if;
  if exists (select 1 from certified_copies where file_version_id = v.id) then raise exception 'This file version is already certified'; end if;

  update reauth_proofs set used_at = now()
    where id = p_reauth and user_id = auth.uid() and purpose = 'certified_copy' and used_at is null and expires_at > now();
  if not found then raise exception 'Re-enter your password to sign the certification' using errcode = '42501'; end if;
  select * into v_signer from user_roles where user_id = auth.uid() and org_id = d.org_id and is_active limit 1;
  v_email := coalesce(jwt_email(), v_signer.email);
  insert into signature_events (org_id, kind, action, meaning, signer_id, signer_name, signer_email, document_id, file_version_id, file_hash)
  values (d.org_id, 'signature', 'certified_copy', 'Certified as a true copy of the original', auth.uid(),
          coalesce(nullif(trim(v_signer.full_name), ''), v_email), v_email, d.id, v.id, v.file_hash)
  returning id into v_sig;
  insert into certified_copies (org_id, study_id, document_id, file_version_id, file_hash, source_description, source_location, source_hash, method, checks, signature_event_id, certified_by)
  values (d.org_id, s.id, d.id, v.id, v.file_hash, trim(p_source_description), nullif(trim(coalesce(p_source_location, '')), ''), nullif(lower(trim(coalesce(p_source_hash, ''))), ''),
          p_method, p_checks, v_sig, auth.uid())
  returning id into v_id;
  perform set_config('app.qc_workflow', 'on', true);   -- a workflow-controlled flag, set only here
  update documents set certified_copy = true where id = d.id;
  perform set_config('app.qc_workflow', 'off', true);
  insert into audit_trail (user_id, org_id, action, study_id, document_id, document_name, field_changed, old_value, new_value, signature_reason)
  values (auth.uid(), d.org_id, 'Certified as a true copy (electronic signature)', d.study_id, d.id, coalesce(nullif(trim(d.custom_file_name), ''), d.artifact_name),
          'certified_copy', 'false', format('file v%s sha256 %s', v.version_no, v.file_hash), replace(p_method, '_', ' ') || ': ' || trim(p_source_description));
  return v_id;
end;
$$;

------------------------------------------------------------------------------
-- 6. Health thresholds per study (D104, HLT-04)
------------------------------------------------------------------------------
alter table health_thresholds add column if not exists study_id uuid references studies(id);
alter table health_thresholds drop constraint if exists health_thresholds_org_id_indicator_key;
create unique index if not exists health_thresholds_scope on health_thresholds (org_id, indicator, coalesce(study_id, '00000000-0000-0000-0000-000000000000'::uuid));
grant execute on function task_overdue_recipients(uuid) to service_role;
