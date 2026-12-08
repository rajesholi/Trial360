-- Part 25 — site-level access within a study (USR-06). Plan: docs/part25-plan.md (D84–D88).

------------------------------------------------------------------------------
-- 1. Sites on the membership (D84)
------------------------------------------------------------------------------
alter table study_members add column if not exists site_ids uuid[];

create or replace function study_members_sites_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.site_ids is not null and cardinality(new.site_ids) = 0 then new.site_ids := null; end if;
  if new.site_ids is not null and (tg_op = 'INSERT' or new.site_ids is distinct from old.site_ids) then
    if exists (select 1 from unnest(new.site_ids) x where not exists (
         select 1 from study_sites ss join studies s on s.id = ss.study_id
         where ss.id = x and s.org_id::text = new.org_id::text and (s.study_id = new.study_id::text or s.id::text = new.study_id::text))) then
      raise exception 'Choose sites of this study';
    end if;
    new.site_ids := array(select distinct x from unnest(new.site_ids) x order by 1);
  end if;
  return new;
end;
$$;
drop trigger if exists study_members_sites_guard on study_members;
create trigger study_members_sites_guard before insert or update on study_members for each row execute function study_members_sites_guard();

------------------------------------------------------------------------------
-- 2. The rule (D85, D87, D88)
------------------------------------------------------------------------------
-- The caller's sites in a study, or null when nothing restricts them.
create or replace function study_site_scope(p_org uuid, p_study text) returns uuid[]
language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_sites uuid[];
begin
  if v_uid is null then return null; end if;
  select role into v_role from user_roles where user_id = v_uid and org_id = p_org and is_active limit 1;
  if v_role is null or v_role in ('System Administrator', 'Sponsor Admin', 'TMF Lead', 'Super User') then return null; end if;
  if exists (select 1 from study_access_grants g where g.user_id = v_uid and g.org_id = p_org and g.study_id = p_study and g.is_active) then
    return null;
  end if;
  -- One unrestricted membership row wins; no restricted row means no restriction.
  if exists (select 1 from study_members m where m.user_id::text = v_uid::text and m.org_id::text = p_org::text and m.study_id::text = p_study
               and coalesce(m.is_active, true) and (m.expires_at is null or m.expires_at > now()) and m.site_ids is null)
     or not exists (select 1 from study_members m where m.user_id::text = v_uid::text and m.org_id::text = p_org::text and m.study_id::text = p_study
               and coalesce(m.is_active, true) and (m.expires_at is null or m.expires_at > now()) and m.site_ids is not null) then
    return null;
  end if;
  select coalesce(array_agg(distinct x), '{}') into v_sites
  from study_members m, unnest(m.site_ids) x
  where m.user_id::text = v_uid::text and m.org_id::text = p_org::text and m.study_id::text = p_study
    and coalesce(m.is_active, true) and (m.expires_at is null or m.expires_at > now());
  return v_sites;
end;
$$;
revoke all on function study_site_scope(uuid, text) from public, anon;
grant execute on function study_site_scope(uuid, text) to authenticated;

-- Can the caller see a record at this level? Study level: yes; country: one of their sites is in it; site: one of theirs.
create or replace function site_scope_ok(p_org uuid, p_study text, p_country uuid, p_site uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  v_sites uuid[] := study_site_scope(p_org, p_study);
begin
  if v_sites is null then return true; end if;
  if p_site is not null then return p_site = any(v_sites); end if;
  if p_country is not null then return exists (select 1 from study_sites ss where ss.id = any(v_sites) and ss.study_country_id = p_country); end if;
  return true;
end;
$$;
revoke all on function site_scope_ok(uuid, text, uuid, uuid) from public, anon;
grant execute on function site_scope_ok(uuid, text, uuid, uuid) to authenticated;

-- The same for tables keyed by studies.id.
create or replace function site_scope_ok_id(p_study uuid, p_country uuid, p_site uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select site_scope_ok(s.org_id, s.study_id, p_country, p_site) from studies s where s.id = p_study), true);
$$;
revoke all on function site_scope_ok_id(uuid, uuid, uuid) from public, anon;
grant execute on function site_scope_ok_id(uuid, uuid, uuid) to authenticated;

------------------------------------------------------------------------------
-- 3. Reads
------------------------------------------------------------------------------
drop policy if exists "documents study read" on documents;
create policy "documents study read" on documents for select using (
  (org_id = (select user_roles.org_id from user_roles where user_roles.user_id = auth.uid() and user_roles.is_active = true limit 1))
  and can_access_study(auth.uid(), study_id, org_id)
  and can_see_document(org_id, study_id, artifact_num, blinded)
  and site_scope_ok(org_id, study_id, study_country_id, study_site_id));

drop policy if exists "documents study update" on documents;
create policy "documents study update" on documents for update using (
  (org_id = (select user_roles.org_id from user_roles where user_roles.user_id = auth.uid() and user_roles.is_active = true limit 1))
  and can_access_study(auth.uid(), study_id, org_id)
  and can_contribute_document(org_id, study_id, artifact_num, blinded)
  and site_scope_ok(org_id, study_id, study_country_id, study_site_id))
with check (
  (org_id = (select user_roles.org_id from user_roles where user_roles.user_id = auth.uid() and user_roles.is_active = true limit 1))
  and can_access_study(auth.uid(), study_id, org_id)
  and can_contribute_document(org_id, study_id, artifact_num, blinded));

-- File versions follow their document (study access, zone permissions, blinding, sites).
drop policy if exists "study members read file versions" on document_file_versions;
create policy "study members read file versions" on document_file_versions for select using (
  (org_id in (select user_roles.org_id from user_roles where user_roles.user_id = auth.uid() and user_roles.is_active))
  and can_access_study(auth.uid(), study_id, org_id)
  and exists (select 1 from documents d where d.id = document_file_versions.document_id));

drop policy if exists "study members read placeholders" on placeholders;
create policy "study members read placeholders" on placeholders for select using (
  (org_id in (select user_roles.org_id from user_roles where user_roles.user_id = auth.uid() and user_roles.is_active))
  and can_access_study_id(study_id) and site_scope_ok_id(study_id, study_country_id, study_site_id));

drop policy if exists "study members read intake" on intake_items;
create policy "study members read intake" on intake_items for select using (
  (org_id in (select user_roles.org_id from user_roles where user_roles.user_id = auth.uid() and user_roles.is_active))
  and can_access_study_id(study_id) and site_scope_ok_id(study_id, study_country_id, study_site_id));
drop policy if exists "uploaders change intake" on intake_items;
create policy "uploaders change intake" on intake_items for update
  using (has_org_permission(org_id, 'upload_document') and can_access_study_id(study_id) and site_scope_ok_id(study_id, study_country_id, study_site_id))
  with check (has_org_permission(org_id, 'upload_document') and can_access_study_id(study_id) and site_scope_ok_id(study_id, study_country_id, study_site_id));

drop policy if exists "study members read findings" on findings;
create policy "study members read findings" on findings for select using (
  (org_id in (select user_roles.org_id from user_roles where user_roles.user_id = auth.uid() and user_roles.is_active))
  and can_access_study_id(study_id) and site_scope_ok_id(study_id, study_country_id, study_site_id));

-- Stored files (storage read policy): record files follow their document, sites included.
create or replace function can_read_document_file(p_name text, p_owner uuid)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_org uuid;
  v_top text := split_part(p_name, '/', 1);
begin
  if v_uid is null then
    return false;
  end if;

  select ur.org_id into v_org
  from user_roles ur
  where ur.user_id = v_uid and ur.is_active = true
  limit 1;

  -- A record file: same access as the document itself (org + study + zone + blinding).
  if exists (select 1 from documents d where d.file_path = p_name) then
    return exists (
      select 1 from documents d
      where d.file_path = p_name
        and d.org_id = v_org
        and can_access_study(v_uid, d.study_id, d.org_id)
        and can_see_document(d.org_id, d.study_id, d.artifact_num, d.blinded)
        and site_scope_ok(d.org_id, d.study_id, d.study_country_id, d.study_site_id)
    );
  end if;

  -- An earlier version of a record file: same access as its document.
  if exists (select 1 from document_file_versions v where v.file_path = p_name) then
    return exists (
      select 1 from document_file_versions v
      join documents d on d.id = v.document_id
      where v.file_path = p_name
        and d.org_id = v_org
        and can_access_study(v_uid, d.study_id, d.org_id)
        and can_see_document(d.org_id, d.study_id, d.artifact_num, d.blinded)
        and site_scope_ok(d.org_id, d.study_id, d.study_country_id, d.study_site_id)
    );
  end if;

  if v_top = 'vault' then
    return split_part(p_name, '/', 2) = v_org::text
       and can_access_study(v_uid, split_part(p_name, '/', 3), v_org);
  end if;

  if v_top = 'messages' then
    -- The uploader always keeps access (covers conversations with no study).
    return p_owner = v_uid or exists (
      select 1
      from conversations c
      join studies s on s.study_id::text = c.study_id::text and s.org_id = v_org
      where c.id::text = split_part(p_name, '/', 2)
        and can_access_study(v_uid, c.study_id::text, v_org)
    );
  end if;

  -- Uploaded but not yet attached to a document (e.g. while the add-document form is open).
  return p_owner = v_uid;
end;
$$;

------------------------------------------------------------------------------
-- 4. Writes (D86)
------------------------------------------------------------------------------
create or replace function documents_site_scope_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_sites uuid[];
begin
  if auth.uid() is null then return new; end if;
  if tg_op = 'UPDATE' and (new.study_site_id, new.study_country_id) is not distinct from (old.study_site_id, old.study_country_id) then
    return new;
  end if;
  v_sites := study_site_scope(new.org_id, new.study_id);
  if v_sites is not null and (new.study_site_id is null or not new.study_site_id = any(v_sites)) then
    raise exception 'Your access is limited to certain sites of this study: file documents at one of your sites' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists documents_site_scope_guard on documents;
create trigger documents_site_scope_guard before insert or update on documents for each row execute function documents_site_scope_guard();
