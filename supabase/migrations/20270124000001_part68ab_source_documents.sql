-- Part 68a/68b (docs/part68-plan.md): Site360 source document builder. Visit plans (the Part 64b model) with the
-- assessments and fields of each visit, kept as versioned JSON content; PI approval with a password re-check; a log of
-- worksheets filed into the ISF.
-- D214 One visit plan per study per site. Versions: draft -> approved -> retired (or draft -> discarded). Only a draft
--      can change; approved and retired content is frozen by a guard (also against the service role). One draft and
--      one approved version per plan.
-- D215 Writes only through the functions below (Site Coordinator, Investigator, Regulatory, System Administrator);
--      Auditors and other site users read. Approval: the study's PI only, with a single-use password proof
--      (isf_reauth_proofs, purpose 'source_docs_approve') and the row_version the PI saw.
-- D216 Every change writes site360_audit_trail with server time and the person (Rule 10).
-- D217 The content is validated by the API (lib/site360/sourceDocs.ts); the database checks shape and size and that
--      an approved version has at least one visit.

-- ---------------------------------------------------------------------------------------------------------------
create table if not exists public.visit_plans (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  site_id uuid not null references public.sites(id),
  study_id uuid not null references public.studies(id),
  name text not null check (length(trim(name)) between 2 and 200),
  created_by uuid,
  created_by_email text,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid,
  delete_reason text
);
create unique index if not exists visit_plans_one_per_study on public.visit_plans (site_id, study_id) where deleted_at is null;

create table if not exists public.visit_plan_versions (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.visit_plans(id),
  org_id uuid not null references public.organizations(id),
  site_id uuid not null references public.sites(id),
  study_id uuid not null references public.studies(id),
  version_no integer not null check (version_no >= 1),
  status text not null default 'draft' check (status in ('draft', 'approved', 'retired', 'discarded')),
  protocol_label text,
  protocol_record_id uuid,
  crf_record_id uuid,
  content jsonb not null default '{"visits": [], "assessments": []}'::jsonb,
  row_version integer not null default 1,
  ai_draft_id uuid,
  created_by uuid,
  created_by_email text,
  created_at timestamptz not null default now(),
  updated_by_email text,
  updated_at timestamptz not null default now(),
  approved_by uuid,
  approved_by_email text,
  approved_at timestamptz,
  approval_proof_id uuid references public.isf_reauth_proofs(id),
  approval_meaning text,
  retired_at timestamptz,
  discarded_at timestamptz,
  discard_reason text,
  unique (plan_id, version_no),
  constraint visit_plan_content_shape check (
    jsonb_typeof(content) = 'object' and jsonb_typeof(content -> 'visits') = 'array'
    and jsonb_typeof(content -> 'assessments') = 'array' and octet_length(content::text) <= 600000)
);
create unique index if not exists visit_plan_one_draft on public.visit_plan_versions (plan_id) where status = 'draft';
create unique index if not exists visit_plan_one_approved on public.visit_plan_versions (plan_id) where status = 'approved';
create index if not exists visit_plan_versions_study on public.visit_plan_versions (study_id);

create table if not exists public.visit_plan_isf_filings (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references public.visit_plan_versions(id),
  org_id uuid not null references public.organizations(id),
  site_id uuid not null references public.sites(id),
  study_id uuid not null references public.studies(id),
  visit_key text not null,
  isf_record_id uuid not null,
  file_hash text not null check (file_hash ~ '^[0-9a-f]{64}$'),
  filed_by uuid,
  filed_by_email text,
  filed_at timestamptz not null default now()
);
create index if not exists visit_plan_isf_filings_version on public.visit_plan_isf_filings (version_id);
create index if not exists visit_plan_isf_filings_study on public.visit_plan_isf_filings (study_id, visit_key);

alter table public.visit_plans enable row level security;
alter table public.visit_plan_versions enable row level security;
alter table public.visit_plan_isf_filings enable row level security;
drop policy if exists "site360 visit plans read" on public.visit_plans;
create policy "site360 visit plans read" on public.visit_plans for select using (org_id = current_org_id());
drop policy if exists "site360 visit plan versions read" on public.visit_plan_versions;
create policy "site360 visit plan versions read" on public.visit_plan_versions for select using (org_id = current_org_id());
drop policy if exists "site360 visit plan filings read" on public.visit_plan_isf_filings;
create policy "site360 visit plan filings read" on public.visit_plan_isf_filings for select using (org_id = current_org_id());
revoke insert, update, delete, truncate on public.visit_plans, public.visit_plan_versions, public.visit_plan_isf_filings
  from public, anon, authenticated;

-- Guards (also bind the service role): no deletes; frozen content once not a draft; filings append-only.
create or replace function public.visit_plan_versions_guard() returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'Visit plan versions cannot be deleted'; end if;
  if new.plan_id <> old.plan_id or new.version_no <> old.version_no or new.org_id <> old.org_id
     or new.site_id <> old.site_id or new.study_id <> old.study_id or new.created_at <> old.created_at then
    raise exception 'Visit plan version identity cannot change';
  end if;
  if old.status = 'draft' then
    if new.status not in ('draft', 'approved', 'discarded') then raise exception 'A draft can only be approved or discarded'; end if;
    return new;
  end if;
  if old.status = 'approved' and new.status = 'retired'
     and new.content = old.content and new.row_version = old.row_version
     and new.approved_at is not distinct from old.approved_at and new.approved_by is not distinct from old.approved_by then
    return new;
  end if;
  raise exception 'An approved, retired or discarded visit plan version cannot be changed';
end;
$$;
drop trigger if exists visit_plan_versions_guard on public.visit_plan_versions;
create trigger visit_plan_versions_guard before update or delete on public.visit_plan_versions
  for each row execute function public.visit_plan_versions_guard();

create or replace function public.visit_plan_filings_guard() returns trigger
language plpgsql as $$
begin
  raise exception 'Source document filings cannot be changed or deleted';
end;
$$;
drop trigger if exists visit_plan_filings_guard on public.visit_plan_isf_filings;
create trigger visit_plan_filings_guard before update or delete on public.visit_plan_isf_filings
  for each row execute function public.visit_plan_filings_guard();

create or replace function public.visit_plans_guard() returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'Visit plans cannot be deleted'; end if;
  return new;
end;
$$;
drop trigger if exists visit_plans_guard on public.visit_plans;
create trigger visit_plans_guard before delete on public.visit_plans
  for each row execute function public.visit_plans_guard();

-- ---------------------------------------------------------------------------------------------------------------
-- Internal: the version, locked, checked against the caller's site for this study.
create or replace function public.site360_vp_version(p_version uuid, p_write boolean)
returns public.visit_plan_versions
language plpgsql security definer set search_path = public as $$
declare
  v visit_plan_versions;
  w record;
begin
  select * into v from visit_plan_versions where id = p_version for update;
  if v.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into w from site360_staff_site(v.study_id, p_write);
  if w.site_id <> v.site_id then raise exception 'not_found' using errcode = 'P0002'; end if;
  return v;
end;
$$;
revoke execute on function public.site360_vp_version(uuid, boolean) from public, anon, authenticated;

create or replace function public.site360_vp_counts(p_content jsonb) returns text
language sql immutable as $$
  select format('%s visits, %s assessments', jsonb_array_length(coalesce(p_content -> 'visits', '[]')),
                jsonb_array_length(coalesce(p_content -> 'assessments', '[]')))
$$;

-- Start the study's plan with an empty draft (version 1).
create or replace function public.site360_vp_start(p_study uuid, p_name text) returns public.visit_plan_versions
language plpgsql security definer set search_path = public as $$
declare
  w record;
  v_plan visit_plans;
  v_row visit_plan_versions;
begin
  select * into w from site360_staff_site(p_study, true);
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'plan_name_required' using errcode = 'P0001'; end if;
  if exists (select 1 from visit_plans where site_id = w.site_id and study_id = p_study and deleted_at is null) then
    raise exception 'plan_exists' using errcode = 'P0001';
  end if;
  insert into visit_plans (org_id, site_id, study_id, name, created_by, created_by_email, created_at)
  values (w.org_id, w.site_id, p_study, trim(p_name), auth.uid(), coalesce(auth.jwt() ->> 'email', 'system'), now())
  returning * into v_plan;
  insert into visit_plan_versions (plan_id, org_id, site_id, study_id, version_no, status, created_by, created_by_email,
    created_at, updated_by_email, updated_at)
  values (v_plan.id, w.org_id, w.site_id, p_study, 1, 'draft', auth.uid(), coalesce(auth.jwt() ->> 'email', 'system'),
    now(), coalesce(auth.jwt() ->> 'email', 'system'), now())
  returning * into v_row;
  perform site360_log(w.org_id, w.site_id, p_study, 'visit_plan', v_plan.id, 'Source documents started', null,
    format('%s, draft version 1', v_plan.name), null);
  return v_row;
end;
$$;

-- Save the whole draft. p_row_version must be the one the editor loaded (no lost updates).
create or replace function public.site360_vp_save_draft(p_version uuid, p_content jsonb, p_row_version integer,
  p_protocol_label text, p_protocol_record uuid, p_crf_record uuid) returns public.visit_plan_versions
language plpgsql security definer set search_path = public as $$
declare
  v visit_plan_versions;
begin
  v := site360_vp_version(p_version, true);
  if v.status <> 'draft' then raise exception 'not_draft' using errcode = 'P0001'; end if;
  if v.row_version <> p_row_version then raise exception 'stale_version' using errcode = 'P0001'; end if;
  if p_content is null or jsonb_typeof(p_content) <> 'object' or jsonb_typeof(p_content -> 'visits') <> 'array'
     or jsonb_typeof(p_content -> 'assessments') <> 'array' or octet_length(p_content::text) > 600000 then
    raise exception 'bad_content' using errcode = 'P0001';
  end if;
  update visit_plan_versions set content = p_content, row_version = row_version + 1,
    protocol_label = nullif(trim(coalesce(p_protocol_label, '')), ''), protocol_record_id = p_protocol_record,
    crf_record_id = p_crf_record, updated_by_email = coalesce(auth.jwt() ->> 'email', 'system'), updated_at = now()
   where id = v.id returning * into v;
  perform site360_log(v.org_id, v.site_id, v.study_id, 'visit_plan_version', v.id, 'Source documents draft saved', null,
    format('Version %s: %s', v.version_no, site360_vp_counts(v.content)), null);
  return v;
end;
$$;

-- A new draft from the latest approved (or retired) version, for changes after approval.
create or replace function public.site360_vp_new_draft(p_plan uuid) returns public.visit_plan_versions
language plpgsql security definer set search_path = public as $$
declare
  w record;
  p visit_plans;
  src visit_plan_versions;
  v_row visit_plan_versions;
begin
  select * into p from visit_plans where id = p_plan and deleted_at is null;
  if p.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into w from site360_staff_site(p.study_id, true);
  if w.site_id <> p.site_id then raise exception 'not_found' using errcode = 'P0002'; end if;
  perform 1 from visit_plans where id = p.id for update;
  if exists (select 1 from visit_plan_versions where plan_id = p.id and status = 'draft') then
    raise exception 'draft_exists' using errcode = 'P0001';
  end if;
  select * into src from visit_plan_versions where plan_id = p.id and status in ('approved', 'retired')
   order by version_no desc limit 1;
  insert into visit_plan_versions (plan_id, org_id, site_id, study_id, version_no, status, protocol_label,
    protocol_record_id, crf_record_id, content, created_by, created_by_email, created_at, updated_by_email, updated_at)
  values (p.id, p.org_id, p.site_id, p.study_id,
    (select coalesce(max(version_no), 0) + 1 from visit_plan_versions where plan_id = p.id), 'draft',
    src.protocol_label, src.protocol_record_id, src.crf_record_id,
    coalesce(src.content, '{"visits": [], "assessments": []}'::jsonb), auth.uid(),
    coalesce(auth.jwt() ->> 'email', 'system'), now(), coalesce(auth.jwt() ->> 'email', 'system'), now())
  returning * into v_row;
  perform site360_log(p.org_id, p.site_id, p.study_id, 'visit_plan_version', v_row.id, 'Source documents new draft',
    case when src.id is null then null else format('Version %s', src.version_no) end,
    format('Draft version %s', v_row.version_no), null);
  return v_row;
end;
$$;

-- Discard a draft with a reason (the row stays).
create or replace function public.site360_vp_discard_draft(p_version uuid, p_reason text) returns public.visit_plan_versions
language plpgsql security definer set search_path = public as $$
declare
  v visit_plan_versions;
begin
  v := site360_vp_version(p_version, true);
  if v.status <> 'draft' then raise exception 'not_draft' using errcode = 'P0001'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required' using errcode = 'P0001'; end if;
  update visit_plan_versions set status = 'discarded', discarded_at = now(), discard_reason = trim(p_reason),
    updated_by_email = coalesce(auth.jwt() ->> 'email', 'system'), updated_at = now()
   where id = v.id returning * into v;
  perform site360_log(v.org_id, v.site_id, v.study_id, 'visit_plan_version', v.id, 'Source documents draft discarded',
    format('Draft version %s', v.version_no), 'Discarded', p_reason);
  return v;
end;
$$;

-- The PI approves the draft they saw (p_row_version), with a password proof. The previous approved version retires.
create or replace function public.site360_vp_approve(p_version uuid, p_row_version integer, p_proof uuid)
returns public.visit_plan_versions
language plpgsql security definer set search_path = public as $$
declare
  v visit_plan_versions;
  old_v visit_plan_versions;
  v_meaning constant text := 'I approve these source documents for use at this site and confirm they match the protocol.';
begin
  v := site360_vp_version(p_version, false);
  if not site360_is_study_pi(v.org_id, v.study_id) then raise exception 'pi_only' using errcode = '42501'; end if;
  if v.status <> 'draft' then raise exception 'not_draft' using errcode = 'P0001'; end if;
  if v.row_version <> p_row_version then raise exception 'stale_version' using errcode = 'P0001'; end if;
  if jsonb_array_length(v.content -> 'visits') = 0 or jsonb_array_length(v.content -> 'assessments') = 0 then
    raise exception 'plan_empty' using errcode = 'P0001';
  end if;
  update isf_reauth_proofs set used_at = now()
   where id = p_proof and user_id = auth.uid() and purpose = 'source_docs_approve' and used_at is null
     and created_at > now() - interval '5 minutes';
  if not found then raise exception 'proof_expired' using errcode = '42501'; end if;

  select * into old_v from visit_plan_versions where plan_id = v.plan_id and status = 'approved' for update;
  if old_v.id is not null then
    update visit_plan_versions set status = 'retired', retired_at = now() where id = old_v.id;
    perform site360_log(old_v.org_id, old_v.site_id, old_v.study_id, 'visit_plan_version', old_v.id,
      'Source documents version retired', 'Approved', format('Replaced by version %s', v.version_no), null);
  end if;
  update visit_plan_versions set status = 'approved', approved_by = auth.uid(),
    approved_by_email = coalesce(auth.jwt() ->> 'email', 'system'), approved_at = now(), approval_proof_id = p_proof,
    approval_meaning = v_meaning
   where id = v.id returning * into v;
  perform site360_log(v.org_id, v.site_id, v.study_id, 'visit_plan_version', v.id, 'Source documents approved by PI',
    format('Draft version %s', v.version_no), format('Approved: %s. Meaning: %s', site360_vp_counts(v.content), v_meaning), null);
  return v;
end;
$$;

-- Record that an approved version's worksheet for one visit was filed into the ISF. Only a record that really holds
-- these bytes in this study's ISF can be named (same check as Part 53b).
create or replace function public.site360_vp_log_filing(p_version uuid, p_visit_key text, p_record uuid, p_sha256 text)
returns public.visit_plan_isf_filings
language plpgsql security definer set search_path = public as $$
declare
  v visit_plan_versions;
  v_row visit_plan_isf_filings;
begin
  v := site360_vp_version(p_version, true);
  if v.status <> 'approved' then raise exception 'not_approved' using errcode = 'P0001'; end if;
  if p_sha256 !~ '^[0-9a-f]{64}$' or not exists (
       select 1 from jsonb_array_elements(v.content -> 'visits') e where e ->> 'key' = p_visit_key) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if not exists (select 1 from isf_document_versions dv where dv.document_id = p_record and dv.study_id = v.study_id
                   and dv.site_id = v.site_id and dv.file_hash = p_sha256) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  insert into visit_plan_isf_filings (version_id, org_id, site_id, study_id, visit_key, isf_record_id, file_hash,
    filed_by, filed_by_email, filed_at)
  values (v.id, v.org_id, v.site_id, v.study_id, p_visit_key, p_record, p_sha256, auth.uid(),
    coalesce(auth.jwt() ->> 'email', 'system'), now())
  returning * into v_row;
  perform site360_log(v.org_id, v.site_id, v.study_id, 'visit_plan_version', v.id, 'Source document filed to ISF', null,
    format('Version %s, visit %s, ISF record %s, SHA-256 %s', v.version_no, p_visit_key, p_record, p_sha256), null);
  return v_row;
end;
$$;

revoke execute on function public.site360_vp_start(uuid, text) from public, anon;
revoke execute on function public.site360_vp_save_draft(uuid, jsonb, integer, text, uuid, uuid) from public, anon;
revoke execute on function public.site360_vp_new_draft(uuid) from public, anon;
revoke execute on function public.site360_vp_discard_draft(uuid, text) from public, anon;
revoke execute on function public.site360_vp_approve(uuid, integer, uuid) from public, anon;
revoke execute on function public.site360_vp_log_filing(uuid, text, uuid, text) from public, anon;
grant execute on function public.site360_vp_start(uuid, text) to authenticated;
grant execute on function public.site360_vp_save_draft(uuid, jsonb, integer, text, uuid, uuid) to authenticated;
grant execute on function public.site360_vp_new_draft(uuid) to authenticated;
grant execute on function public.site360_vp_discard_draft(uuid, text) to authenticated;
grant execute on function public.site360_vp_approve(uuid, integer, uuid) to authenticated;
grant execute on function public.site360_vp_log_filing(uuid, text, uuid, text) to authenticated;
