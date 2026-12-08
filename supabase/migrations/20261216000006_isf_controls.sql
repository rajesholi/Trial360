-- ISF rebuild Phase 5 (docs/isf/plan.md ISF-D15, ISF Plan 6, 7.2, 8.3-8.4): who can see and file what.
--
-- * isf_can_access_study: the ISF's own access check. site360_can_access_study (a Site360 function, unchanged) lets in
--   inactive Site Coordinator/PI roles and deactivated or expired study members; the ISF now counts only active roles
--   and active, unexpired study memberships (and refuses a user whose role in the organisation is inactive). Every ISF
--   policy and function uses it from here on.
-- * Restricted sections (isf_restricted_sections): records filed under a restricted section (by default ISF_03.02
--   Participant Consent and ISF_13.04 Unblinding Documentation) are visible only to the roles named for it (default PI and
--   ISF owner). Enforced for records, versions, stored files, AI suggestions, queries and audit entries about them.
--   Placeholders stay visible. Changed only by the PI or ISF owner, with a reason.
-- * Training before filing (ISF Plan 6): isf_training_records per ISF; when the ISF's training_required switch is on,
--   only people with a current training record can file or add versions. Off by default.
-- * Access review (ISF Plan 7.2): isf_access_reviews keeps a snapshot of everyone who can open the ISF and the
--   reviewer's notes; the next review is due access_review_months later (default 6).
-- * Storage: ISF files can be read only by people who can see the record; users upload only to their own staging folder.
begin;

------------------------------------------------------------------------------
-- Access and visibility
------------------------------------------------------------------------------
create or replace function isf_can_access_study(p_org_id uuid, p_study_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
    -- A user whose role in this organisation is switched off has no access, whatever else they hold.
    and not exists (select 1 from user_roles x where x.user_id = auth.uid() and x.org_id = p_org_id and not x.is_active)
    and (
      exists (select 1 from user_roles ur where ur.user_id = auth.uid() and ur.org_id = p_org_id and ur.is_active
        and ur.role in ('Site Coordinator', 'PI'))
      or exists (select 1 from study_members sm where sm.user_id = auth.uid()::text and sm.study_id = p_study_id::text
        and sm.org_id = p_org_id::text and coalesce(sm.is_active, true) and sm.deactivated_at is null
        and (sm.expires_at is null or sm.expires_at > now()))
    )
$$;

create table if not exists isf_restricted_sections (
  id uuid primary key default gen_random_uuid(),
  index_id uuid not null references isf_indexes(id),
  org_id uuid not null references organizations(id),
  site_id uuid not null references sites(id),
  study_id uuid not null references studies(id),
  section_code text not null,
  allowed_roles text[] not null check (cardinality(allowed_roles) between 1 and 20),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by_email text,
  unique (index_id, section_code)
);
alter table isf_restricted_sections enable row level security;
drop trigger if exists isf_restricted_sections_no_delete on isf_restricted_sections;
create trigger isf_restricted_sections_no_delete before delete on isf_restricted_sections for each row execute function isf_no_delete();

-- Can the caller see records filed under this section of this ISF?
create or replace function isf_section_visible(p_index_id uuid, p_section_code text) returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (select 1 from isf_restricted_sections r where r.index_id = p_index_id and r.section_code = p_section_code and r.is_active)
    or exists (
      select 1 from isf_restricted_sections r
      where r.index_id = p_index_id and r.section_code = p_section_code and r.is_active
        and (
          exists (select 1 from user_roles ur where ur.user_id = auth.uid() and ur.org_id = r.org_id and ur.is_active and ur.role = any(r.allowed_roles))
          or exists (select 1 from study_members sm where sm.user_id = auth.uid()::text and sm.study_id = r.study_id::text and sm.org_id = r.org_id::text
            and coalesce(sm.is_active, true) and sm.deactivated_at is null and (sm.expires_at is null or sm.expires_at > now())
            and sm.role = any(r.allowed_roles))
        )
    )
$$;

-- Records filed before the ISF Index (no placeholder) are not in a section and stay visible.
create or replace function isf_record_visible(p_index_item_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select isf_section_visible(i.index_id, i.section_code) from isf_index_items i where i.id = p_index_item_id), true)
$$;

create or replace function isf_doc_id_visible(p_document_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select isf_record_visible(d.index_item_id) from isf_documents d where d.id = p_document_id), true)
$$;

------------------------------------------------------------------------------
-- Training and access review
------------------------------------------------------------------------------
alter table isf_indexes add column if not exists training_required boolean not null default false;
alter table isf_indexes add column if not exists access_review_months int not null default 6 check (access_review_months between 1 and 24);

create table if not exists isf_training_records (
  id uuid primary key default gen_random_uuid(),
  index_id uuid not null references isf_indexes(id),
  org_id uuid not null references organizations(id),
  site_id uuid not null references sites(id),
  study_id uuid not null references studies(id),
  user_id uuid not null,
  user_email text,
  topic text not null,
  trained_on date not null,
  valid_until date,
  evidence_record_id uuid references isf_documents(id),
  recorded_by uuid not null,
  recorded_by_email text,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by_email text,
  revoke_reason text,
  check (valid_until is null or valid_until >= trained_on)
);
create index if not exists isf_training_records_index_user on isf_training_records (index_id, user_id);
alter table isf_training_records enable row level security;
drop trigger if exists isf_training_records_no_delete on isf_training_records;
create trigger isf_training_records_no_delete before delete on isf_training_records for each row execute function isf_no_delete();

create table if not exists isf_access_reviews (
  id uuid primary key default gen_random_uuid(),
  index_id uuid not null references isf_indexes(id),
  org_id uuid not null references organizations(id),
  site_id uuid not null references sites(id),
  study_id uuid not null references studies(id),
  reviewed_by uuid not null,
  reviewed_by_email text,
  reviewed_at timestamptz not null default now(),
  people jsonb not null,
  notes text not null,
  next_due date not null
);
alter table isf_access_reviews enable row level security;
create or replace function isf_access_reviews_append_only() returns trigger
language plpgsql as $$
begin
  raise exception 'isf_access_reviews is append-only: % is not allowed', tg_op using errcode = '42501';
end;
$$;
drop trigger if exists isf_access_reviews_append_only on isf_access_reviews;
create trigger isf_access_reviews_append_only before update or delete on isf_access_reviews for each row execute function isf_access_reviews_append_only();

create or replace function isf_user_trained(p_index_id uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from isf_training_records t where t.index_id = p_index_id and t.user_id = p_user and t.revoked_at is null
    and t.trained_on <= (now() at time zone 'utc')::date + 1 and (t.valid_until is null or t.valid_until >= (now() at time zone 'utc')::date))
$$;

-- Everyone who is let into this ISF by role or by study membership, whether that access is current, and training.
create or replace function isf_study_people(p_index_id uuid)
returns table (user_id uuid, email text, name text, role text, via text, has_access boolean, reason text, trained_on date, valid_until date, training_id uuid)
language plpgsql stable security definer set search_path = public as $$
declare
  v isf_indexes;
begin
  select * into v from isf_indexes where id = p_index_id;
  if not found or not isf_can_access_study(v.org_id, v.study_id) then raise exception 'ISF Index not found' using errcode = 'P0002'; end if;
  return query
  with people as (
    select ur.user_id as uid, ur.email as mail, coalesce(nullif(ur.display_name, ''), ur.full_name) as nm, ur.role as rl, 'organisation role'::text as how,
      ur.is_active as ok, case when ur.is_active then null else 'role switched off' end as why
    from user_roles ur where ur.org_id = v.org_id and ur.role in ('Site Coordinator', 'PI')
    union all
    select sm.user_id::uuid, sm.email, sm.full_name, sm.role, 'study member',
      coalesce(sm.is_active, true) and sm.deactivated_at is null and (sm.expires_at is null or sm.expires_at > now())
        and not exists (select 1 from user_roles x where x.user_id = sm.user_id::uuid and x.org_id = v.org_id and not x.is_active),
      case when sm.deactivated_at is not null or not coalesce(sm.is_active, true) then 'membership deactivated'
           when sm.expires_at is not null and sm.expires_at <= now() then 'membership expired'
           when exists (select 1 from user_roles x where x.user_id = sm.user_id::uuid and x.org_id = v.org_id and not x.is_active) then 'role switched off' end
    from study_members sm where sm.study_id = v.study_id::text and sm.org_id = v.org_id::text and sm.user_id ~ '^[0-9a-f-]{36}$'
  ), best as (
    select distinct on (p.uid) p.* from people p order by p.uid, p.ok desc, p.how
  )
  select b.uid, b.mail, b.nm, b.rl, b.how, b.ok, b.why, t.trained_on, t.valid_until, t.id
  from best b
  left join lateral (select tr.* from isf_training_records tr where tr.index_id = v.id and tr.user_id = b.uid and tr.revoked_at is null
    order by tr.trained_on desc limit 1) t on true
  order by b.ok desc, b.mail;
end;
$$;

------------------------------------------------------------------------------
-- Functions regenerated from 20261216000001 / 20261216000004 with isf_can_access_study (no other change):
-- isf_require_manage, isf_decide_na, isf_confirm_na, isf_add_query, isf_lock_query.
------------------------------------------------------------------------------
create or replace function isf_require_manage(p_org_id uuid, p_study_id uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not (isf_config_admin(p_org_id) and isf_can_access_study(p_org_id, p_study_id)) then
    raise exception 'You do not have permission to change this ISF Index' using errcode = '42501';
  end if;
end;
$$;

create or replace function isf_decide_na(p_index_id uuid, p_items uuid[], p_approve boolean, p_proof uuid, p_comment text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_index isf_indexes;
  r isf_index_items;
  v_comment text := nullif(btrim(coalesce(p_comment, '')), '');
  v_sig uuid;
begin
  select * into v_index from isf_indexes where id = p_index_id;
  if not found then raise exception 'ISF Index not found' using errcode = 'P0002'; end if;
  if not (isf_can_approve(v_index.org_id) and isf_can_access_study(v_index.org_id, v_index.study_id)) then
    raise exception 'Only the PI or the ISF owner can approve Not Applicable' using errcode = '42501';
  end if;
  if not p_approve and (v_comment is null or length(v_comment) < 3) then
    raise exception 'Give a reason for rejecting (at least 3 characters)' using errcode = '22023';
  end if;

  -- The password re-check: single use, this user, recent.
  update isf_reauth_proofs set used_at = now()
  where id = p_proof and user_id = auth.uid() and purpose = 'isf_na_decision' and used_at is null
    and created_at > now() - interval '5 minutes';
  if not found then
    raise exception 'Your password confirmation has expired or was already used. Enter your password again.' using errcode = '42501';
  end if;

  for r in select * from isf_lock_items(p_index_id, p_items) loop
    if r.na_proposed_by is null or r.applicability <> 'Applicable' then
      raise exception '% has no Not Applicable proposal to decide', r.subartifact_code using errcode = '22023';
    end if;
    if r.na_proposed_by = auth.uid() then
      raise exception 'You proposed % as Not Applicable; another person must approve it', r.subartifact_code using errcode = '42501';
    end if;
  end loop;

  insert into isf_signature_events (org_id, site_id, study_id, signer_id, signer_email, meaning, reason, item_ids, proof_id)
  values (v_index.org_id, v_index.site_id, v_index.study_id, auth.uid(), jwt_email(),
    case when p_approve then 'Approved as Not Applicable' else 'Rejected Not Applicable proposal' end, v_comment, p_items, p_proof)
  returning id into v_sig;

  for r in select * from isf_index_items where id = any(p_items) and index_id = p_index_id order by subartifact_code loop
    if p_approve then
      update isf_index_items set applicability = 'Not Applicable', na_approved_by = auth.uid(), na_approved_by_email = jwt_email(),
        na_approved_at = now(), na_signature_id = v_sig, reassess_due = false, reassess_reason = null,
        updated_at = now(), updated_by_email = jwt_email()
      where id = r.id;
      perform isf_index_audit(v_index, 'ISF index Not Applicable approved (signed): ' || r.subartifact_code, 'Applicable', 'Not Applicable', r.na_rationale);
    else
      update isf_index_items set na_rationale = null, na_proposed_by = null, na_proposed_by_email = null, na_proposed_at = null,
        updated_at = now(), updated_by_email = jwt_email()
      where id = r.id;
      perform isf_index_audit(v_index, 'ISF index Not Applicable rejected (signed): ' || r.subartifact_code, r.na_rationale, null, v_comment);
    end if;
  end loop;
  return v_sig;
end;
$$;

create or replace function isf_confirm_na(p_index_id uuid, p_items uuid[], p_comment text) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_index isf_indexes;
  r isf_index_items;
  v_comment text := isf_text(p_comment, 3, 'Comment');
  v_n int := 0;
begin
  select * into v_index from isf_indexes where id = p_index_id;
  if not found then raise exception 'ISF Index not found' using errcode = 'P0002'; end if;
  if not (isf_can_approve(v_index.org_id) and isf_can_access_study(v_index.org_id, v_index.study_id)) then
    raise exception 'Only the PI or the ISF owner can confirm Not Applicable' using errcode = '42501';
  end if;
  for r in select * from isf_lock_items(p_index_id, p_items) loop
    continue when not r.reassess_due;
    update isf_index_items set reassess_due = false, reassess_reason = null, updated_at = now(), updated_by_email = jwt_email() where id = r.id;
    perform isf_index_audit(v_index, 'ISF index Not Applicable confirmed after reassessment: ' || r.subartifact_code, r.reassess_reason, 'Not Applicable', v_comment);
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

create or replace function isf_add_query(p_site_id uuid, p_study_id uuid, p_query_number text, p_description text, p_raised_by_name text,
  p_assigned_to_name text, p_priority text, p_due_date date, p_document_id uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
  q isf_queries;
  v_desc text := isf_text(p_description, 3, 'Description');
begin
  select org_id into v_org from sites where id = p_site_id;
  if v_org is null or not isf_can_access_study(v_org, p_study_id) then raise exception 'Study not found at this site' using errcode = 'P0002'; end if;
  if coalesce(p_priority, 'Medium') not in ('High', 'Medium', 'Low') then raise exception 'Priority must be High, Medium or Low' using errcode = '22023'; end if;
  if p_document_id is not null and not exists (select 1 from isf_documents where id = p_document_id and site_id = p_site_id and study_id = p_study_id) then
    raise exception 'The record is not in this ISF' using errcode = '22023';
  end if;
  insert into isf_queries (org_id, site_id, study_id, query_number, description, raised_by_name, assigned_to_name, priority, due_date, document_id, status)
  values (v_org, p_site_id, p_study_id, nullif(btrim(coalesce(p_query_number, '')), ''), v_desc,
    coalesce(nullif(btrim(coalesce(p_raised_by_name, '')), ''), jwt_email()), nullif(btrim(coalesce(p_assigned_to_name, '')), ''),
    coalesce(p_priority, 'Medium'), p_due_date, p_document_id, 'Open')
  returning * into q;
  perform isf_query_audit(q, 'ISF query raised', null, v_desc, null);
  return q.id;
end;
$$;

create or replace function isf_lock_query(p_id uuid) returns isf_queries
language plpgsql security definer set search_path = public as $$
declare q isf_queries;
begin
  select * into q from isf_queries where id = p_id for update;
  if not found or not isf_can_access_study(q.org_id, q.study_id) then raise exception 'Query not found' using errcode = 'P0002'; end if;
  return q;
end;
$$;


------------------------------------------------------------------------------
-- Records: visibility of restricted sections and training before filing.
------------------------------------------------------------------------------
create or replace function isf_lock_record(p_doc uuid) returns isf_documents
language plpgsql security definer set search_path = public as $$
declare d isf_documents;
begin
  select * into d from isf_documents where id = p_doc for update;
  if not found or not isf_can_access_study(d.org_id, d.study_id) or not isf_record_visible(d.index_item_id) then
    raise exception 'Record not found' using errcode = 'P0002';
  end if;
  return d;
end;
$$;

-- Raises when the ISF requires training and the caller has no current training record.
create or replace function isf_require_training(p_index_id uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if exists (select 1 from isf_indexes where id = p_index_id and training_required) and not isf_user_trained(p_index_id, auth.uid()) then
    raise exception 'Your ISF training must be recorded before you can file records in this ISF (ISF Plan 6). Ask the PI or the ISF owner.' using errcode = '42501';
  end if;
end;
$$;

create or replace function isf_add_record(p_item uuid, p_receipt uuid, p_title text, p_record_label text, p_received_date date,
  p_effective_date date, p_expiry_date date, p_paper_location text, p_note text, p_ai_override_reason text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  i isf_index_items;
  r isf_upload_receipts;
  d isf_documents;
  s isf_ai_suggestions;
  v_artifact text;
  v_title text := isf_text(p_title, 2, 'Title');
  v_filed text;
  v_override text := nullif(btrim(coalesce(p_ai_override_reason, '')), '');
begin
  select * into i from isf_index_items where id = p_item for update;
  if not found or not isf_can_access_study(i.org_id, i.study_id) then raise exception 'Placeholder not found' using errcode = 'P0002'; end if;
  if not isf_section_visible(i.index_id, i.section_code) then
    raise exception 'Section % is restricted; only the roles named for it can file there', i.section_code using errcode = '42501';
  end if;
  perform isf_require_training(i.index_id);
  if i.applicability = 'Not Applicable' then
    raise exception '% is Not Applicable for this study; make it Applicable before filing', i.subartifact_code using errcode = '22023';
  end if;
  perform isf_check_dates(p_received_date, p_effective_date, p_expiry_date);
  r := isf_take_receipt(p_receipt, i.site_id, i.study_id);

  select * into s from isf_ai_suggestions where receipt_id = r.id order by created_at desc limit 1 for update;
  if found and (s.outcome = 'not_trial_record'
      or (s.outcome = 'no_clear_match' and exists (select 1 from jsonb_array_elements(s.low_confidence_guesses) g where g->>'subartifact_code' = i.subartifact_code)))
     and length(coalesce(v_override, '')) < 10 then
    raise exception 'The AI flagged this file. Say why you are filing it here (at least 10 characters).' using errcode = '22023';
  end if;

  select name into v_artifact from isf_rm_artifacts where version = i.rm_version and code = i.artifact_code;
  v_filed := isf_filed_name(i.study_id, i.site_id, i.subartifact_code, 1, r.file_name);

  insert into isf_documents (org_id, site_id, study_id, title, zone, section, artifact_num, artifact_name, index_item_id, subartifact_code,
    record_label, paper_location, received_date, effective_date, expiry_date, version, version_no, status,
    file_path, file_name, file_size, file_hash, filed_name, comments)
  values (i.org_id, i.site_id, i.study_id, v_title, i.zone_code, i.section_code, i.artifact_code, v_artifact, i.id, i.subartifact_code,
    nullif(btrim(coalesce(p_record_label, '')), ''), nullif(btrim(coalesce(p_paper_location, '')), ''), p_received_date, p_effective_date, p_expiry_date,
    '1', 1, 'Draft', r.path, r.file_name, r.file_size, r.file_hash, v_filed,
    case when nullif(btrim(coalesce(p_note, '')), '') is not null then isf_note(null, p_note) end)
  returning * into d;

  insert into isf_document_versions (document_id, org_id, site_id, study_id, version_no, file_path, file_name, filed_name, file_size, file_hash,
    mime_type, note, uploaded_by, uploaded_by_email, receipt_id)
  values (d.id, d.org_id, d.site_id, d.study_id, 1, r.path, r.file_name, v_filed, r.file_size, r.file_hash, r.mime_type,
    nullif(btrim(coalesce(p_note, '')), ''), auth.uid(), jwt_email(), r.id);

  perform isf_record_audit(d, 'ISF record filed: ' || i.subartifact_code, null, format('%s (v1, sha256 %s)', v_filed, r.file_hash), null);

  if s.id is not null then
    update isf_ai_suggestions set record_id = d.id, decided_item_id = i.id, decided_by = auth.uid(), decided_at = now(), override_reason = v_override,
      decision = case when s.suggestions->0->>'subartifact_code' = i.subartifact_code then 'accepted' else 'changed' end
    where id = s.id;
    perform isf_record_audit(d, 'ISF AI suggestion ' || case when s.suggestions->0->>'subartifact_code' = i.subartifact_code then 'accepted' else 'not used' end,
      s.suggestions->0->>'subartifact_code', i.subartifact_code, v_override);
  end if;
  return d.id;
end;
$$;

create or replace function isf_add_version(p_doc uuid, p_receipt uuid, p_note text) returns int
language plpgsql security definer set search_path = public as $$
declare
  d isf_documents := isf_lock_record(p_doc);
  r isf_upload_receipts;
  v_no int;
  v_filed text;
  v_note text := isf_text(p_note, 3, 'What changed');
  v_index uuid;
begin
  if d.status = 'Archived' then raise exception 'Restore the record before adding a version' using errcode = '22023'; end if;
  select coalesce((select index_id from isf_index_items where id = d.index_item_id),
    (select id from isf_indexes where site_id = d.site_id and study_id = d.study_id)) into v_index;
  if v_index is not null then perform isf_require_training(v_index); end if;
  r := isf_take_receipt(p_receipt, d.site_id, d.study_id);
  select coalesce(max(version_no), 0) + 1 into v_no from isf_document_versions where document_id = d.id;
  v_filed := isf_filed_name(d.study_id, d.site_id, coalesce(d.subartifact_code, d.artifact_num), v_no, r.file_name);

  insert into isf_document_versions (document_id, org_id, site_id, study_id, version_no, file_path, file_name, filed_name, file_size, file_hash,
    mime_type, note, uploaded_by, uploaded_by_email, receipt_id)
  values (d.id, d.org_id, d.site_id, d.study_id, v_no, r.path, r.file_name, v_filed, r.file_size, r.file_hash, r.mime_type, v_note,
    auth.uid(), jwt_email(), r.id);

  update isf_documents set version = v_no::text, version_no = v_no, file_path = r.path, file_name = r.file_name, file_size = r.file_size,
    file_hash = r.file_hash, filed_name = v_filed, status = 'Draft', approved_at = null, approved_by = null, approved_by_email = null,
    submitted_at = null, submitted_by_email = null, comments = isf_note(d.comments, format('Version %s: %s', v_no, v_note))
  where id = d.id;
  perform isf_record_audit(d, 'ISF record new version', format('v%s (%s)', d.version_no, d.status), format('v%s %s (sha256 %s)', v_no, v_filed, r.file_hash), v_note);
  return v_no;
end;
$$;

create or replace function isf_move_record(p_doc uuid, p_item uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  d isf_documents := isf_lock_record(p_doc);
  i isf_index_items;
  v_reason text := isf_text(p_reason, 3, 'Reason');
  v_artifact text;
begin
  if not isf_config_admin(d.org_id) then raise exception 'Only the PI or the ISF owner can move a record' using errcode = '42501'; end if;
  select * into i from isf_index_items where id = p_item;
  if not found or i.site_id <> d.site_id or (d.study_id is not null and i.study_id <> d.study_id) then
    raise exception 'Placeholder not found in this ISF' using errcode = 'P0002';
  end if;
  if not isf_can_access_study(i.org_id, i.study_id) then raise exception 'Placeholder not found in this ISF' using errcode = 'P0002'; end if;
  if not isf_section_visible(i.index_id, i.section_code) then
    raise exception 'Section % is restricted; only the roles named for it can file there', i.section_code using errcode = '42501';
  end if;
  if i.id = d.index_item_id then raise exception 'The record is already filed there' using errcode = '22023'; end if;
  if i.applicability = 'Not Applicable' then raise exception '% is Not Applicable for this study', i.subartifact_code using errcode = '22023'; end if;
  select name into v_artifact from isf_rm_artifacts where version = i.rm_version and code = i.artifact_code;
  update isf_documents set study_id = i.study_id, index_item_id = i.id, subartifact_code = i.subartifact_code, zone = i.zone_code,
    section = i.section_code, artifact_num = i.artifact_code, artifact_name = v_artifact where id = d.id;
  d.study_id := i.study_id;
  perform isf_record_audit(d, 'ISF record moved', coalesce(d.subartifact_code, d.artifact_num), i.subartifact_code, v_reason);
end;
$$;

------------------------------------------------------------------------------
-- Restricted sections: defaults for every ISF, set at start, changed by the PI / ISF owner.
------------------------------------------------------------------------------
create or replace function isf_default_restrictions(v_index isf_indexes) returns void
language sql security definer set search_path = public as $$
  insert into isf_restricted_sections (index_id, org_id, site_id, study_id, section_code, allowed_roles, updated_by_email)
  select v_index.id, v_index.org_id, v_index.site_id, v_index.study_id, s.code, array['Investigator', 'PI', 'Site Coordinator'], 'system default'
  from isf_rm_sections s where s.version = v_index.rm_version and s.code in ('ISF_03.02', 'ISF_13.04')
  on conflict (index_id, section_code) do nothing
$$;

create or replace function isf_start_index(p_site_id uuid, p_study_id uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
  v_version text;
  v_index isf_indexes;
  v_n int;
begin
  select org_id into v_org from sites where id = p_site_id;
  if v_org is null then raise exception 'Site not found' using errcode = 'P0002'; end if;
  if not exists (select 1 from studies where id = p_study_id) then raise exception 'Study not found' using errcode = 'P0002'; end if;
  perform isf_require_manage(v_org, p_study_id);

  perform pg_advisory_xact_lock(hashtext('isf_index:' || p_site_id::text || ':' || p_study_id::text));
  select * into v_index from isf_indexes where site_id = p_site_id and study_id = p_study_id;
  if found then return v_index.id; end if;

  select version into v_version from isf_rm_versions order by loaded_at desc, version desc limit 1;
  if v_version is null then raise exception 'The ISF Reference Model is not loaded' using errcode = 'P0002'; end if;

  insert into isf_indexes (org_id, site_id, study_id, rm_version, started_by, started_by_email)
  values (v_org, p_site_id, p_study_id, v_version, auth.uid(), jwt_email())
  returning * into v_index;

  insert into isf_index_items (index_id, org_id, site_id, study_id, rm_version, subartifact_code, artifact_code, section_code, zone_code, inclusion, updated_by_email)
  select v_index.id, v_org, p_site_id, p_study_id, v_version, s.code, s.artifact_code, a.section_code, a.zone_code, s.inclusion, jwt_email()
  from isf_rm_subartifacts s join isf_rm_artifacts a on a.version = s.version and a.code = s.artifact_code
  where s.version = v_version
  order by s.sort_order;
  get diagnostics v_n = row_count;

  perform isf_default_restrictions(v_index);
  perform isf_index_audit(v_index, 'ISF index started', null, format('%s placeholders from ISF RM %s; ISF_03.02 and ISF_13.04 restricted to the PI and ISF owner', v_n, v_version), null);
  return v_index.id;
end;
$$;

-- Existing ISFs get the default restrictions too.
select isf_default_restrictions(x) from isf_indexes x;

create or replace function isf_set_section_restriction(p_index_id uuid, p_section_code text, p_active boolean, p_roles text[], p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v isf_indexes;
  r isf_restricted_sections;
  v_reason text := isf_text(p_reason, 3, 'Reason');
  v_roles text[] := array(select distinct btrim(x) from unnest(coalesce(p_roles, '{}')) x where btrim(x) <> '' order by 1);
begin
  select * into v from isf_indexes where id = p_index_id;
  if not found then raise exception 'ISF Index not found' using errcode = 'P0002'; end if;
  if not (isf_can_approve(v.org_id) and isf_can_access_study(v.org_id, v.study_id)) then
    raise exception 'Only the PI or the ISF owner can change restricted sections' using errcode = '42501';
  end if;
  if not exists (select 1 from isf_rm_sections where version = v.rm_version and code = p_section_code) then
    raise exception 'Section % is not in the reference model', p_section_code using errcode = '22023';
  end if;
  if p_active and cardinality(v_roles) = 0 then raise exception 'Name at least one role that can see the section' using errcode = '22023'; end if;
  -- The person restricting a section must keep access to it.
  if p_active and not exists (select 1 from user_roles ur where ur.user_id = auth.uid() and ur.org_id = v.org_id and ur.is_active and ur.role = any(v_roles))
     and not exists (select 1 from study_members sm where sm.user_id = auth.uid()::text and sm.study_id = v.study_id::text and sm.org_id = v.org_id::text
       and coalesce(sm.is_active, true) and sm.deactivated_at is null and (sm.expires_at is null or sm.expires_at > now()) and sm.role = any(v_roles)) then
    raise exception 'Include your own role, or you would lose access to the section' using errcode = '22023';
  end if;
  select * into r from isf_restricted_sections where index_id = v.id and section_code = p_section_code;
  insert into isf_restricted_sections (index_id, org_id, site_id, study_id, section_code, allowed_roles, is_active, updated_by_email)
  values (v.id, v.org_id, v.site_id, v.study_id, p_section_code, case when cardinality(v_roles) > 0 then v_roles else array['Investigator', 'PI', 'Site Coordinator'] end, p_active, jwt_email())
  on conflict (index_id, section_code) do update set allowed_roles = excluded.allowed_roles, is_active = excluded.is_active, updated_at = now(), updated_by_email = jwt_email();
  perform isf_index_audit(v, 'ISF section restriction ' || case when p_active then 'set: ' else 'lifted: ' end || p_section_code,
    case when r.id is null or not r.is_active then 'not restricted' else array_to_string(r.allowed_roles, ', ') end,
    case when p_active then array_to_string(v_roles, ', ') else 'not restricted' end, v_reason);
end;
$$;

------------------------------------------------------------------------------
-- Training (ISF Plan 6)
------------------------------------------------------------------------------
create or replace function isf_set_training_required(p_index_id uuid, p_required boolean, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v isf_indexes;
  v_reason text := isf_text(p_reason, 3, 'Reason');
begin
  select * into v from isf_indexes where id = p_index_id for update;
  if not found then raise exception 'ISF Index not found' using errcode = 'P0002'; end if;
  if not (isf_can_approve(v.org_id) and isf_can_access_study(v.org_id, v.study_id)) then
    raise exception 'Only the PI or the ISF owner can change this' using errcode = '42501';
  end if;
  if p_required and not isf_user_trained(v.id, auth.uid()) then
    raise exception 'Record your own ISF training first, or you could not file either' using errcode = '22023';
  end if;
  update isf_indexes set training_required = p_required where id = v.id;
  perform isf_index_audit(v, 'ISF training before filing ' || case when p_required then 'required' else 'not required' end,
    v.training_required::text, p_required::text, v_reason);
end;
$$;

create or replace function isf_record_training(p_index_id uuid, p_user uuid, p_topic text, p_trained_on date, p_valid_until date, p_evidence_record uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v isf_indexes;
  p record;
  v_topic text := isf_text(p_topic, 3, 'Training');
  v_id uuid;
begin
  select * into v from isf_indexes where id = p_index_id;
  if not found then raise exception 'ISF Index not found' using errcode = 'P0002'; end if;
  if not (isf_can_approve(v.org_id) and isf_can_access_study(v.org_id, v.study_id)) then
    raise exception 'Only the PI or the ISF owner can record ISF training' using errcode = '42501';
  end if;
  select * into p from isf_study_people(v.id) x where x.user_id = p_user;
  if not found or not p.has_access then raise exception 'That person has no access to this ISF' using errcode = '22023'; end if;
  if p_trained_on is null or p_trained_on > (now() at time zone 'utc')::date + 1 then raise exception 'The training date can''t be in the future' using errcode = '22023'; end if;
  if p_valid_until is not null and p_valid_until < p_trained_on then raise exception 'Valid until is before the training date' using errcode = '22023'; end if;
  if p_evidence_record is not null and not exists (select 1 from isf_documents where id = p_evidence_record and site_id = v.site_id and study_id = v.study_id) then
    raise exception 'The evidence record is not in this ISF' using errcode = '22023';
  end if;
  insert into isf_training_records (index_id, org_id, site_id, study_id, user_id, user_email, topic, trained_on, valid_until, evidence_record_id, recorded_by, recorded_by_email)
  values (v.id, v.org_id, v.site_id, v.study_id, p_user, p.email, v_topic, p_trained_on, p_valid_until, p_evidence_record, auth.uid(), jwt_email())
  returning id into v_id;
  perform isf_index_audit(v, 'ISF training recorded: ' || coalesce(p.email, p_user::text), null,
    format('%s on %s%s', v_topic, p_trained_on, coalesce(', valid until ' || p_valid_until, '')), null);
  return v_id;
end;
$$;

create or replace function isf_revoke_training(p_training_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  t isf_training_records;
  v isf_indexes;
  v_reason text := isf_text(p_reason, 3, 'Reason');
begin
  select * into t from isf_training_records where id = p_training_id for update;
  if not found then raise exception 'Training record not found' using errcode = 'P0002'; end if;
  select * into v from isf_indexes where id = t.index_id;
  if not (isf_can_approve(v.org_id) and isf_can_access_study(v.org_id, v.study_id)) then
    raise exception 'Only the PI or the ISF owner can withdraw ISF training' using errcode = '42501';
  end if;
  if t.revoked_at is not null then raise exception 'Already withdrawn' using errcode = '22023'; end if;
  update isf_training_records set revoked_at = now(), revoked_by_email = jwt_email(), revoke_reason = v_reason where id = t.id;
  perform isf_index_audit(v, 'ISF training withdrawn: ' || coalesce(t.user_email, t.user_id::text), format('%s on %s', t.topic, t.trained_on), null, v_reason);
end;
$$;

-- Training rows: no edits except withdrawing.
create or replace function isf_training_guard() returns trigger
language plpgsql as $$
begin
  if (new.index_id, new.user_id, new.topic, new.trained_on, new.valid_until, new.evidence_record_id, new.recorded_by, new.created_at)
     is distinct from (old.index_id, old.user_id, old.topic, old.trained_on, old.valid_until, old.evidence_record_id, old.recorded_by, old.created_at)
     or old.revoked_at is not null then
    raise exception 'A training record can only be withdrawn, not changed' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists isf_training_guard on isf_training_records;
create trigger isf_training_guard before update on isf_training_records for each row execute function isf_training_guard();

------------------------------------------------------------------------------
-- Access review (ISF Plan 7.2)
------------------------------------------------------------------------------
create or replace function isf_record_access_review(p_index_id uuid, p_notes text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v isf_indexes;
  v_notes text := isf_text(p_notes, 10, 'Review notes');
  v_people jsonb;
  v_id uuid;
  v_due date;
begin
  select * into v from isf_indexes where id = p_index_id;
  if not found then raise exception 'ISF Index not found' using errcode = 'P0002'; end if;
  if not (isf_can_approve(v.org_id) and isf_can_access_study(v.org_id, v.study_id)) then
    raise exception 'Only the PI or the ISF owner can record an access review' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(to_jsonb(p)), '[]') into v_people from isf_study_people(v.id) p;
  v_due := ((now() at time zone 'utc')::date + make_interval(months => v.access_review_months))::date;
  insert into isf_access_reviews (index_id, org_id, site_id, study_id, reviewed_by, reviewed_by_email, people, notes, next_due)
  values (v.id, v.org_id, v.site_id, v.study_id, auth.uid(), jwt_email(), v_people, v_notes, v_due)
  returning id into v_id;
  perform isf_index_audit(v, 'ISF access review recorded', null, format('%s people reviewed; next review due %s', jsonb_array_length(v_people), v_due), v_notes);
  return v_id;
end;
$$;

create or replace function isf_set_access_review_months(p_index_id uuid, p_months int, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v isf_indexes;
  v_reason text := isf_text(p_reason, 3, 'Reason');
begin
  select * into v from isf_indexes where id = p_index_id for update;
  if not found then raise exception 'ISF Index not found' using errcode = 'P0002'; end if;
  if not (isf_can_approve(v.org_id) and isf_can_access_study(v.org_id, v.study_id)) then
    raise exception 'Only the PI or the ISF owner can change this' using errcode = '42501';
  end if;
  if p_months is null or p_months < 1 or p_months > 24 then raise exception 'Choose 1 to 24 months' using errcode = '22023'; end if;
  update isf_indexes set access_review_months = p_months where id = v.id;
  perform isf_index_audit(v, 'ISF access review interval changed', v.access_review_months::text || ' months', p_months::text || ' months', v_reason);
end;
$$;

------------------------------------------------------------------------------
-- Read policies: the ISF access check everywhere, and restricted sections.
------------------------------------------------------------------------------
drop policy if exists "site study members read isf indexes" on isf_indexes;
create policy "site study members read isf indexes" on isf_indexes for select using (isf_can_access_study(org_id, study_id));
drop policy if exists "site study members read isf index items" on isf_index_items;
create policy "site study members read isf index items" on isf_index_items for select using (isf_can_access_study(org_id, study_id));
drop policy if exists "site study members read isf signatures" on isf_signature_events;
create policy "site study members read isf signatures" on isf_signature_events for select using (isf_can_access_study(org_id, study_id));
drop policy if exists "site study members read isf documents" on isf_documents;
create policy "site study members read isf documents" on isf_documents for select
  using (isf_can_access_study(org_id, study_id) and isf_record_visible(index_item_id));
drop policy if exists "site study members read isf versions" on isf_document_versions;
create policy "site study members read isf versions" on isf_document_versions for select
  using (isf_can_access_study(org_id, study_id) and isf_doc_id_visible(document_id));
drop policy if exists "site study members read isf queries" on isf_queries;
create policy "site study members read isf queries" on isf_queries for select
  using (isf_can_access_study(org_id, study_id) and (document_id is null or isf_doc_id_visible(document_id)));
drop policy if exists "site study members read isf ai suggestions" on isf_ai_suggestions;
create policy "site study members read isf ai suggestions" on isf_ai_suggestions for select
  using (isf_can_access_study(org_id, study_id) and (decided_item_id is null or isf_record_visible(decided_item_id)));
drop policy if exists "site study members read isf restricted sections" on isf_restricted_sections;
create policy "site study members read isf restricted sections" on isf_restricted_sections for select using (isf_can_access_study(org_id, study_id));
drop policy if exists "site study members read isf training" on isf_training_records;
create policy "site study members read isf training" on isf_training_records for select using (isf_can_access_study(org_id, study_id));
drop policy if exists "site study members read isf access reviews" on isf_access_reviews;
create policy "site study members read isf access reviews" on isf_access_reviews for select using (isf_can_access_study(org_id, study_id));
-- Audit entries about a record in a restricted section are visible only to those who can see the record.
drop policy if exists "site members read isf audit" on isf_audit_trail;
create policy "site members read isf audit" on isf_audit_trail for select
  using (org_id in (select org_id from user_roles where user_id = auth.uid() and is_active) and (document_id is null or isf_doc_id_visible(document_id)));

------------------------------------------------------------------------------
-- Storage: read only files of records the caller can see; upload only to the caller's own staging folder.
------------------------------------------------------------------------------
create index if not exists isf_document_versions_file_path on isf_document_versions (file_path);
create index if not exists isf_documents_file_path on isf_documents (file_path);

create or replace function isf_file_readable(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and (
    (split_part(p_name, '/', 2) = 'staging' and split_part(p_name, '/', 3) = auth.uid()::text)
    or exists (select 1 from isf_document_versions v join isf_documents d on d.id = v.document_id
      where v.file_path = p_name and isf_can_access_study(d.org_id, d.study_id) and isf_record_visible(d.index_item_id))
    or exists (select 1 from isf_documents d
      where d.file_path = p_name and (d.study_id is null or isf_can_access_study(d.org_id, d.study_id)) and isf_record_visible(d.index_item_id)
        and exists (select 1 from user_roles ur where ur.user_id = auth.uid() and ur.org_id = d.org_id and ur.is_active))
  )
$$;

create or replace function isf_staging_writable(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and split_part(p_name, '/', 2) = 'staging' and split_part(p_name, '/', 3) = auth.uid()::text
    and exists (select 1 from sites s join user_roles ur on ur.org_id = s.org_id
      where s.id::text = split_part(p_name, '/', 1) and ur.user_id = auth.uid() and ur.is_active)
$$;

drop policy if exists "isf bucket read" on storage.objects;
create policy "isf bucket read" on storage.objects for select to authenticated using (bucket_id = 'isf-documents' and isf_file_readable(name));
drop policy if exists "isf bucket upload" on storage.objects;
create policy "isf bucket upload" on storage.objects for insert to authenticated with check (bucket_id = 'isf-documents' and isf_staging_writable(name));

------------------------------------------------------------------------------
-- Grants
------------------------------------------------------------------------------
revoke all on function isf_set_section_restriction(uuid, text, boolean, text[], text), isf_set_training_required(uuid, boolean, text),
  isf_record_training(uuid, uuid, text, date, date, uuid), isf_revoke_training(uuid, text), isf_record_access_review(uuid, text),
  isf_set_access_review_months(uuid, int, text), isf_study_people(uuid), isf_default_restrictions(isf_indexes), isf_require_training(uuid) from public, anon;
grant execute on function isf_set_section_restriction(uuid, text, boolean, text[], text), isf_set_training_required(uuid, boolean, text),
  isf_record_training(uuid, uuid, text, date, date, uuid), isf_revoke_training(uuid, text), isf_record_access_review(uuid, text),
  isf_set_access_review_months(uuid, int, text), isf_study_people(uuid) to authenticated;
revoke all on function isf_default_restrictions(isf_indexes), isf_require_training(uuid), isf_user_trained(uuid, uuid) from authenticated;
revoke all on function isf_user_trained(uuid, uuid) from public, anon;

commit;
