-- Part 33c — Document check-out / check-in (docs/part33-plan.md D151).
--
-- A user who may upload documents checks out a Draft document. While it is checked out only the holder can change the
-- document row (new file version, metadata); everyone else is refused by documents_checkout_guard. The holder checks
-- in by adding a new file version (POST /documents/:id/file calls checkin_document) or cancels; an administrator
-- (manage_roles) can release the lock with a reason. Status changes wait until the document is checked in.
-- The checkout columns change only through these functions; every step is audited with server time.

alter table documents add column if not exists checked_out_by uuid;
alter table documents add column if not exists checked_out_at timestamptz;
alter table documents add column if not exists checkout_note text check (checkout_note is null or length(checkout_note) <= 500);

create or replace function documents_checkout_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_holder text;
begin
  if auth.uid() is null then return new; end if;   -- server and maintenance jobs
  if (new.checked_out_by, new.checked_out_at, new.checkout_note) is distinct from (old.checked_out_by, old.checked_out_at, old.checkout_note)
     and coalesce(current_setting('app.document_checkout', true), '') <> 'on' then
    raise exception 'Use Check out / Check in to lock or unlock a document';
  end if;
  if old.checked_out_by is null or coalesce(current_setting('app.document_checkout', true), '') = 'on' then
    return new;
  end if;
  if old.checked_out_by <> auth.uid() then
    select coalesce(nullif(trim(full_name), ''), email) into v_holder from user_roles where user_id = old.checked_out_by limit 1;
    raise exception 'This document is checked out by % since % UTC; it can be changed after it is checked in',
      coalesce(v_holder, 'another user'), to_char(old.checked_out_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI');
  end if;
  if new.status is distinct from old.status or new.deleted_at is distinct from old.deleted_at then
    raise exception 'Check the document in before submitting, deleting or changing its status';
  end if;
  return new;
end;
$$;
drop trigger if exists documents_checkout_guard on documents;
create trigger documents_checkout_guard before update on documents for each row execute function documents_checkout_guard();

-- Shared: load the document the caller may see, with a row lock.
create or replace function checkout_target(p_doc uuid) returns documents
language plpgsql security definer set search_path = public as $$
declare
  d documents;
begin
  select * into d from documents where id = p_doc and deleted_at is null for update;
  if not found or not can_access_study(auth.uid(), d.study_id, d.org_id) then raise exception 'Not found' using errcode = '42501'; end if;
  return d;
end;
$$;
revoke all on function checkout_target(uuid) from public, anon, authenticated;

create or replace function checkout_document(p_doc uuid, p_note text default null) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare
  d documents := checkout_target(p_doc);
  v_at timestamptz := now();
begin
  if not has_org_permission(d.org_id, 'upload_document') then raise exception 'Your role does not allow checking out documents' using errcode = '42501'; end if;
  if d.status <> 'Draft' then raise exception 'Only Draft documents can be checked out. For a Final document, start a revision first.'; end if;
  if d.checked_out_by is not null then raise exception 'This document is already checked out'; end if;
  perform set_config('app.document_checkout', 'on', true);
  update documents set checked_out_by = auth.uid(), checked_out_at = v_at, checkout_note = nullif(trim(coalesce(p_note, '')), '') where id = d.id;
  perform set_config('app.document_checkout', 'off', true);
  insert into audit_trail (user_id, user_email, org_id, action, document_id, study_id, field_changed, new_value, document_name)
  values (auth.uid(), coalesce(jwt_email(), 'system'), d.org_id, 'Document checked out', d.id, d.study_id, 'checkout',
          coalesce(nullif(trim(coalesce(p_note, '')), ''), 'checked out'), coalesce(nullif(trim(d.custom_file_name), ''), d.artifact_name));
  return v_at;
end;
$$;

-- Holder: check in (after a new file version) or cancel.
create or replace function checkin_document(p_doc uuid, p_cancelled boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare
  d documents := checkout_target(p_doc);
begin
  if d.checked_out_by is null then raise exception 'This document is not checked out'; end if;
  if d.checked_out_by <> auth.uid() then raise exception 'Only the person who checked the document out can check it in'; end if;
  perform set_config('app.document_checkout', 'on', true);
  update documents set checked_out_by = null, checked_out_at = null, checkout_note = null where id = d.id;
  perform set_config('app.document_checkout', 'off', true);
  insert into audit_trail (user_id, user_email, org_id, action, document_id, study_id, field_changed, old_value, document_name)
  values (auth.uid(), coalesce(jwt_email(), 'system'), d.org_id, case when p_cancelled then 'Check-out cancelled' else 'Document checked in' end,
          d.id, d.study_id, 'checkout', 'checked out since ' || to_char(d.checked_out_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC',
          coalesce(nullif(trim(d.custom_file_name), ''), d.artifact_name));
end;
$$;

-- Administrator: release someone else's lock with a reason.
create or replace function release_checkout(p_doc uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  d documents := checkout_target(p_doc);
begin
  if not has_org_permission(d.org_id, 'manage_roles') then raise exception 'Only administrators can release a check-out' using errcode = '42501'; end if;
  if d.checked_out_by is null then raise exception 'This document is not checked out'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Give a reason for releasing the check-out'; end if;
  perform set_config('app.document_checkout', 'on', true);
  update documents set checked_out_by = null, checked_out_at = null, checkout_note = null where id = d.id;
  perform set_config('app.document_checkout', 'off', true);
  insert into audit_trail (user_id, user_email, org_id, action, document_id, study_id, field_changed, old_value, new_value, signature_reason, document_name)
  values (auth.uid(), coalesce(jwt_email(), 'system'), d.org_id, 'Check-out released by administrator', d.id, d.study_id, 'checkout',
          'checked out by ' || coalesce((select email from user_roles where user_id = d.checked_out_by limit 1), d.checked_out_by::text),
          'released', trim(p_reason), coalesce(nullif(trim(d.custom_file_name), ''), d.artifact_name));
end;
$$;

do $$
declare f text;
begin
  foreach f in array array['checkout_document(uuid,text)', 'checkin_document(uuid,boolean)', 'release_checkout(uuid,text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
