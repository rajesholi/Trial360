-- ISF rebuild Phase 2 (docs/isf/plan.md ISF-D06, D09..D12): records are filed to ISF Index placeholders, every
-- version is a new stored file with a server-computed SHA-256, and records move through Draft -> Under Review ->
-- Approved (or back to Draft) only through ISF functions.
--
-- * Upload: the browser puts the file in <site>/staging/<user>/..., the API (service role) re-reads it, hashes it,
--   copies it to <site>/<study>/records/<receipt>/<sha256>.<ext> and writes a single-use isf_upload_receipts row.
--   isf_add_record()/isf_add_version() consume the receipt, so file path, size and hash always come from the server.
-- * isf_documents: the two "ALL" policies (one let any member of the organisation read and change every study's
--   records) are replaced by read access for the study's site users. Users write only through the functions below.
-- * isf_document_versions: append-only, one row per stored file.
-- * Every change writes the hash-chained isf_audit_trail with the record id; comments carry server time.
begin;

alter table isf_documents add column if not exists index_item_id uuid references isf_index_items(id);
alter table isf_documents add column if not exists subartifact_code text;
alter table isf_documents add column if not exists record_label text;
alter table isf_documents add column if not exists paper_location text;
alter table isf_documents add column if not exists received_date date;
alter table isf_documents add column if not exists version_no int;
alter table isf_documents add column if not exists file_hash text;
alter table isf_documents add column if not exists filed_name text;
alter table isf_documents add column if not exists submitted_at timestamptz;
alter table isf_documents add column if not exists submitted_by_email text;
create index if not exists isf_documents_index_item on isf_documents (index_item_id);
create index if not exists isf_documents_site_study on isf_documents (site_id, study_id);

create table if not exists isf_upload_receipts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  org_id uuid not null references organizations(id),
  site_id uuid not null references sites(id),
  study_id uuid not null references studies(id),
  path text not null,
  file_name text not null,
  file_size bigint not null,
  file_hash text not null check (file_hash ~ '^[0-9a-f]{64}$'),
  mime_type text,
  created_at timestamptz not null default now(),
  used_at timestamptz
);
alter table isf_upload_receipts enable row level security;  -- service role only

create table if not exists isf_document_versions (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references isf_documents(id),
  org_id uuid not null references organizations(id),
  site_id uuid not null references sites(id),
  study_id uuid not null references studies(id),
  version_no int not null check (version_no >= 1),
  file_path text not null,
  file_name text not null,
  filed_name text not null,
  file_size bigint not null,
  file_hash text not null,
  mime_type text,
  note text,
  uploaded_by uuid,
  uploaded_by_email text,
  receipt_id uuid not null references isf_upload_receipts(id),
  created_at timestamptz not null default now(),
  unique (document_id, version_no)
);
create index if not exists isf_document_versions_hash on isf_document_versions (site_id, study_id, file_hash);
alter table isf_document_versions enable row level security;
drop policy if exists "site study members read isf versions" on isf_document_versions;
create policy "site study members read isf versions" on isf_document_versions for select
  using (site360_can_access_study(org_id, study_id));

create or replace function isf_versions_append_only() returns trigger
language plpgsql as $$
begin
  raise exception 'isf_document_versions is append-only: % is not allowed', tg_op using errcode = '42501';
end;
$$;
drop trigger if exists isf_document_versions_append_only on isf_document_versions;
create trigger isf_document_versions_append_only before update or delete on isf_document_versions
  for each row execute function isf_versions_append_only();

-- Records: read by the study's site users; no direct writes.
drop policy if exists "org isolation" on isf_documents;
drop policy if exists "site360 study access" on isf_documents;
drop policy if exists "site study members read isf documents" on isf_documents;
create policy "site study members read isf documents" on isf_documents for select
  using (site360_can_access_study(org_id, study_id));

------------------------------------------------------------------------------
-- Helpers
------------------------------------------------------------------------------
create or replace function isf_record_audit(d isf_documents, p_action text, p_prev text, p_new text, p_reason text) returns void
language sql security definer set search_path = public as $$
  insert into isf_audit_trail (org_id, site_id, study_id, document_id, action, previous_value, new_value, signature_reason)
  values (d.org_id, d.site_id, d.study_id, d.id, p_action, p_prev, p_new, p_reason)
$$;

-- A comment line with the server's time and the signed-in user's email.
create or replace function isf_note(p_existing text, p_text text) returns text
language sql stable set search_path = public as $$
  select concat_ws(E'\n', nullif(p_existing, ''),
    format('[%s UTC - %s]: %s', to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI'), coalesce(jwt_email(), 'system'), btrim(p_text)))
$$;

-- Suggested ISF RM file name (User Guide 3.1): StudyID_SiteID_Artifact_Subartifact_vN_YYYY-MM-DD.ext
create or replace function isf_filed_name(p_study_id uuid, p_site_id uuid, p_subartifact text, p_version int, p_file_name text) returns text
language plpgsql stable security definer set search_path = public as $$
declare
  v_study text; v_site text; v_sub text; v_ext text;
  clean text := '[^A-Za-z0-9.-]+';
begin
  select regexp_replace(coalesce(study_id, id::text), clean, '-', 'g') into v_study from studies where id = p_study_id;
  select regexp_replace(coalesce(nullif(site_code, ''), left(id::text, 8)), clean, '-', 'g') into v_site from sites where id = p_site_id;
  select regexp_replace(initcap(s.name), '[^A-Za-z0-9]+', '', 'g') into v_sub
    from isf_index_items i join isf_rm_subartifacts s on s.version = i.rm_version and s.code = i.subartifact_code
    where i.subartifact_code = p_subartifact limit 1;
  v_ext := lower(substring(p_file_name from '\.([A-Za-z0-9]{1,8})$'));
  return concat_ws('_', v_study, v_site, split_part(p_subartifact, '-', 1), coalesce(v_sub, p_subartifact), 'v' || p_version,
    to_char(now() at time zone 'utc', 'YYYY-MM-DD')) || coalesce('.' || v_ext, '');
end;
$$;

-- Consumes the caller's upload receipt for this site and study.
create or replace function isf_take_receipt(p_receipt uuid, p_site_id uuid, p_study_id uuid) returns isf_upload_receipts
language plpgsql security definer set search_path = public as $$
declare r isf_upload_receipts;
begin
  update isf_upload_receipts set used_at = now()
  where id = p_receipt and user_id = auth.uid() and site_id = p_site_id and study_id = p_study_id
    and used_at is null and created_at > now() - interval '1 hour'
  returning * into r;
  if not found then raise exception 'The uploaded file has expired or was already used. Upload it again.' using errcode = '22023'; end if;
  return r;
end;
$$;

create or replace function isf_lock_record(p_doc uuid) returns isf_documents
language plpgsql security definer set search_path = public as $$
declare d isf_documents;
begin
  select * into d from isf_documents where id = p_doc for update;
  if not found or not site360_can_access_study(d.org_id, d.study_id) then
    raise exception 'Record not found' using errcode = 'P0002';
  end if;
  return d;
end;
$$;

create or replace function isf_check_dates(p_received date, p_effective date, p_expiry date) returns void
language plpgsql stable as $$
begin
  -- A site's own "today" may be one day ahead of UTC (Asia, Australia).
  if p_received > (now() at time zone 'utc')::date + 1 then raise exception 'The received date can''t be in the future' using errcode = '22023'; end if;
  if p_expiry is not null and p_effective is not null and p_expiry < p_effective then
    raise exception 'The expiry date is before the effective date' using errcode = '22023';
  end if;
end;
$$;

------------------------------------------------------------------------------
-- File a new record to a placeholder (any site user of the study). Starts as Draft, version 1.
------------------------------------------------------------------------------
create or replace function isf_add_record(p_item uuid, p_receipt uuid, p_title text, p_record_label text, p_received_date date,
  p_effective_date date, p_expiry_date date, p_paper_location text, p_note text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  i isf_index_items;
  r isf_upload_receipts;
  d isf_documents;
  v_artifact text;
  v_title text := isf_text(p_title, 2, 'Title');
  v_filed text;
begin
  select * into i from isf_index_items where id = p_item for update;
  if not found or not site360_can_access_study(i.org_id, i.study_id) then raise exception 'Placeholder not found' using errcode = 'P0002'; end if;
  if i.applicability = 'Not Applicable' then
    raise exception '% is Not Applicable for this study; make it Applicable before filing', i.subartifact_code using errcode = '22023';
  end if;
  perform isf_check_dates(p_received_date, p_effective_date, p_expiry_date);
  r := isf_take_receipt(p_receipt, i.site_id, i.study_id);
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
  return d.id;
end;
$$;

------------------------------------------------------------------------------
-- New version: a new stored file; the old ones stay. A reviewed record goes back to Draft for review.
------------------------------------------------------------------------------
create or replace function isf_add_version(p_doc uuid, p_receipt uuid, p_note text) returns int
language plpgsql security definer set search_path = public as $$
declare
  d isf_documents := isf_lock_record(p_doc);
  r isf_upload_receipts;
  v_no int;
  v_filed text;
  v_note text := isf_text(p_note, 3, 'What changed');
begin
  if d.status = 'Archived' then raise exception 'Restore the record before adding a version' using errcode = '22023'; end if;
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

------------------------------------------------------------------------------
-- Details. Each changed field is audited with its old and new value.
------------------------------------------------------------------------------
create or replace function isf_update_record(p_doc uuid, p_title text, p_record_label text, p_received_date date, p_effective_date date,
  p_expiry_date date, p_paper_location text, p_reason text) returns int
language plpgsql security definer set search_path = public as $$
declare
  d isf_documents := isf_lock_record(p_doc);
  v_reason text := isf_text(p_reason, 3, 'Reason');
  v_title text := isf_text(p_title, 2, 'Title');
  v_label text := nullif(btrim(coalesce(p_record_label, '')), '');
  v_paper text := nullif(btrim(coalesce(p_paper_location, '')), '');
  v_n int := 0;
begin
  if d.status = 'Archived' then raise exception 'Restore the record before changing it' using errcode = '22023'; end if;
  if d.status = 'Approved' and not isf_config_admin(d.org_id) then
    raise exception 'Only the PI or the ISF owner can change an approved record' using errcode = '42501';
  end if;
  perform isf_check_dates(p_received_date, p_effective_date, p_expiry_date);
  if v_title is distinct from d.title then perform isf_record_audit(d, 'ISF record changed: title', d.title, v_title, v_reason); v_n := v_n + 1; end if;
  if v_label is distinct from d.record_label then perform isf_record_audit(d, 'ISF record changed: label', d.record_label, v_label, v_reason); v_n := v_n + 1; end if;
  if p_received_date is distinct from d.received_date then perform isf_record_audit(d, 'ISF record changed: received date', d.received_date::text, p_received_date::text, v_reason); v_n := v_n + 1; end if;
  if p_effective_date is distinct from d.effective_date then perform isf_record_audit(d, 'ISF record changed: effective date', d.effective_date::text, p_effective_date::text, v_reason); v_n := v_n + 1; end if;
  if p_expiry_date is distinct from d.expiry_date then perform isf_record_audit(d, 'ISF record changed: expiry date', d.expiry_date::text, p_expiry_date::text, v_reason); v_n := v_n + 1; end if;
  if v_paper is distinct from d.paper_location then perform isf_record_audit(d, 'ISF record changed: paper original location', d.paper_location, v_paper, v_reason); v_n := v_n + 1; end if;
  if v_n > 0 then
    update isf_documents set title = v_title, record_label = v_label, received_date = p_received_date, effective_date = p_effective_date,
      expiry_date = p_expiry_date, paper_location = v_paper where id = d.id;
  end if;
  return v_n;
end;
$$;

------------------------------------------------------------------------------
-- Move a misfiled record to another placeholder of the same ISF (PI / ISF owner). The file is not touched.
------------------------------------------------------------------------------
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
  -- A record filed before the ISF Index may have no study yet; moving it places it in that study's ISF.
  if not found or i.site_id <> d.site_id or (d.study_id is not null and i.study_id <> d.study_id) then
    raise exception 'Placeholder not found in this ISF' using errcode = 'P0002';
  end if;
  if not site360_can_access_study(i.org_id, i.study_id) then raise exception 'Placeholder not found in this ISF' using errcode = 'P0002'; end if;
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
-- Review: submit (any site user), approve (PI / ISF owner, not the uploader of this version), return to Draft.
------------------------------------------------------------------------------
create or replace function isf_review_record(p_doc uuid, p_action text, p_comment text) returns text
language plpgsql security definer set search_path = public as $$
declare
  d isf_documents := isf_lock_record(p_doc);
  v_comment text := nullif(btrim(coalesce(p_comment, '')), '');
  v_uploader uuid;
  v_to text;
begin
  if p_action = 'submit' then
    if d.status <> 'Draft' then raise exception 'Only a Draft record can be sent for review' using errcode = '22023'; end if;
    if d.file_path is null then raise exception 'Upload the file before sending it for review' using errcode = '22023'; end if;
    v_to := 'Under Review';
    update isf_documents set status = v_to, submitted_at = now(), submitted_by_email = jwt_email(),
      comments = case when v_comment is null then comments else isf_note(comments, v_comment) end
    where id = d.id;
  elsif p_action = 'approve' then
    if d.status <> 'Under Review' then raise exception 'Only a record under review can be approved' using errcode = '22023'; end if;
    if not isf_config_admin(d.org_id) then raise exception 'Only the PI or the ISF owner can approve records' using errcode = '42501'; end if;
    select uploaded_by into v_uploader from isf_document_versions where document_id = d.id order by version_no desc limit 1;
    if v_uploader = auth.uid() then raise exception 'You uploaded this version; another person must approve it' using errcode = '42501'; end if;
    v_to := 'Approved';
    update isf_documents set status = v_to, approved_at = now(), approved_by = auth.uid(), approved_by_email = jwt_email(),
      comments = case when v_comment is null then comments else isf_note(comments, v_comment) end
    where id = d.id;
  elsif p_action = 'return' then
    if d.status not in ('Under Review', 'Approved') then raise exception 'Only a record under review or approved can be returned' using errcode = '22023'; end if;
    if not isf_config_admin(d.org_id) then raise exception 'Only the PI or the ISF owner can return records' using errcode = '42501'; end if;
    if v_comment is null or length(v_comment) < 3 then raise exception 'Say what needs fixing (at least 3 characters)' using errcode = '22023'; end if;
    v_to := 'Draft';
    update isf_documents set status = v_to, approved_at = null, approved_by = null, approved_by_email = null, submitted_at = null,
      submitted_by_email = null, comments = isf_note(comments, 'Returned: ' || v_comment)
    where id = d.id;
  else
    raise exception 'Unknown review action %', p_action using errcode = '22023';
  end if;
  perform isf_record_audit(d, 'ISF record ' || case p_action when 'submit' then 'sent for review' when 'approve' then 'approved' else 'returned to Draft' end,
    d.status, v_to, v_comment);
  return v_to;
end;
$$;

create or replace function isf_comment_record(p_doc uuid, p_text text) returns void
language plpgsql security definer set search_path = public as $$
declare
  d isf_documents := isf_lock_record(p_doc);
  v_text text := isf_text(p_text, 1, 'Comment');
begin
  update isf_documents set comments = isf_note(comments, v_text) where id = d.id;
  perform isf_record_audit(d, 'ISF record comment', null, v_text, null);
end;
$$;

------------------------------------------------------------------------------
-- Archive and restore (soft delete, PI / ISF owner, reason required).
------------------------------------------------------------------------------
create or replace function isf_archive_record(p_doc uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  d isf_documents := isf_lock_record(p_doc);
  v_reason text := isf_text(p_reason, 3, 'Reason');
begin
  if not isf_config_admin(d.org_id) then raise exception 'Only the PI or the ISF owner can archive records' using errcode = '42501'; end if;
  if d.status = 'Archived' then raise exception 'The record is already archived' using errcode = '22023'; end if;
  update isf_documents set status = 'Archived', pre_archive_status = d.status, archived_at = now(), archived_by = jwt_email(), archive_reason = v_reason
  where id = d.id;
  perform isf_record_audit(d, 'ISF record archived', d.status, 'Archived', v_reason);
end;
$$;

create or replace function isf_restore_record(p_doc uuid, p_reason text) returns text
language plpgsql security definer set search_path = public as $$
declare
  d isf_documents := isf_lock_record(p_doc);
  v_reason text := isf_text(p_reason, 3, 'Reason');
  v_to text;
begin
  if not isf_config_admin(d.org_id) then raise exception 'Only the PI or the ISF owner can restore records' using errcode = '42501'; end if;
  if d.status <> 'Archived' then raise exception 'The record is not archived' using errcode = '22023'; end if;
  v_to := coalesce(nullif(d.pre_archive_status, 'Archived'), 'Draft');
  update isf_documents set status = v_to, pre_archive_status = null, archived_at = null, archived_by = null, archive_reason = null where id = d.id;
  perform isf_record_audit(d, 'ISF record restored', 'Archived', v_to, v_reason);
  return v_to;
end;
$$;

revoke all on function isf_add_record(uuid, uuid, text, text, date, date, date, text, text), isf_add_version(uuid, uuid, text),
  isf_update_record(uuid, text, text, date, date, date, text, text), isf_move_record(uuid, uuid, text),
  isf_review_record(uuid, text, text), isf_comment_record(uuid, text), isf_archive_record(uuid, text), isf_restore_record(uuid, text),
  isf_take_receipt(uuid, uuid, uuid), isf_lock_record(uuid), isf_record_audit(isf_documents, text, text, text, text),
  isf_filed_name(uuid, uuid, text, int, text) from public, anon;
grant execute on function isf_add_record(uuid, uuid, text, text, date, date, date, text, text), isf_add_version(uuid, uuid, text),
  isf_update_record(uuid, text, text, date, date, date, text, text), isf_move_record(uuid, uuid, text),
  isf_review_record(uuid, text, text), isf_comment_record(uuid, text), isf_archive_record(uuid, text), isf_restore_record(uuid, text)
  to authenticated;
revoke all on function isf_take_receipt(uuid, uuid, uuid), isf_lock_record(uuid), isf_record_audit(isf_documents, text, text, text, text),
  isf_filed_name(uuid, uuid, text, int, text) from authenticated;

commit;
