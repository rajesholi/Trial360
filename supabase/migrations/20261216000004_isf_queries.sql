-- ISF rebuild Phase 3 (docs/isf/plan.md ISF-D12): ISF queries are written only through ISF functions.
-- isf_queries had the same two "ALL" policies as isf_documents (one let any member of the organisation change every
-- study's queries). Now: read by the study's site users; raise, resolve and reopen through the functions below, which
-- keep the Fix 4 server stamps (trigger isf_queries_server_stamps) and write the hash-chained isf_audit_trail.
begin;

drop policy if exists "org isolation" on isf_queries;
drop policy if exists "site360 study access" on isf_queries;
drop policy if exists "site study members read isf queries" on isf_queries;
create policy "site study members read isf queries" on isf_queries for select
  using (site360_can_access_study(org_id, study_id));

create or replace function isf_query_audit(q isf_queries, p_action text, p_prev text, p_new text, p_reason text) returns void
language sql security definer set search_path = public as $$
  insert into isf_audit_trail (org_id, site_id, study_id, document_id, action, previous_value, new_value, signature_reason)
  values (q.org_id, q.site_id, q.study_id, q.document_id, p_action, p_prev, p_new, p_reason)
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
  if v_org is null or not site360_can_access_study(v_org, p_study_id) then raise exception 'Study not found at this site' using errcode = 'P0002'; end if;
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
  if not found or not site360_can_access_study(q.org_id, q.study_id) then raise exception 'Query not found' using errcode = 'P0002'; end if;
  return q;
end;
$$;

create or replace function isf_resolve_query(p_id uuid, p_response text) returns void
language plpgsql security definer set search_path = public as $$
declare
  q isf_queries := isf_lock_query(p_id);
  v_resp text := isf_text(p_response, 3, 'Response');
begin
  if q.status = 'Resolved' then raise exception 'The query is already resolved' using errcode = '22023'; end if;
  update isf_queries set status = 'Resolved', response = concat_ws(E'\n', nullif(q.response, ''), v_resp) where id = q.id;
  perform isf_query_audit(q, 'ISF query resolved', q.status, 'Resolved', v_resp);
end;
$$;

create or replace function isf_reopen_query(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  q isf_queries := isf_lock_query(p_id);
  v_reason text := isf_text(p_reason, 3, 'Reason');
begin
  if q.status <> 'Resolved' then raise exception 'Only a resolved query can be reopened' using errcode = '22023'; end if;
  update isf_queries set status = 'Open' where id = q.id;
  perform isf_query_audit(q, 'ISF query reopened', 'Resolved', 'Open', v_reason);
end;
$$;

revoke all on function isf_add_query(uuid, uuid, text, text, text, text, text, date, uuid), isf_resolve_query(uuid, text), isf_reopen_query(uuid, text),
  isf_lock_query(uuid), isf_query_audit(isf_queries, text, text, text, text) from public, anon;
grant execute on function isf_add_query(uuid, uuid, text, text, text, text, text, date, uuid), isf_resolve_query(uuid, text), isf_reopen_query(uuid, text) to authenticated;
revoke all on function isf_lock_query(uuid), isf_query_audit(isf_queries, text, text, text, text) from authenticated;

commit;
