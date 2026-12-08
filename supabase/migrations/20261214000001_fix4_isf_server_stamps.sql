-- Fix 4: ISF queries and tickets take their timestamps and actors from the server (rule 10, Pillar 6), and ISF
-- documents, queries and tickets can't be hard deleted (rule 9; documents are archived instead).
-- isf_documents and isf_artifact_config already have server stamps (20261009000001, 20261010000001).
-- Same pattern: a signed-in user's values are replaced; service-role writes (no auth.uid()) are left as given.
begin;

------------------------------------------------------------------------------
-- isf_queries: created_at, updated_at, raised_by, resolved_at
------------------------------------------------------------------------------
create or replace function isf_queries_server_stamps() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then return new; end if;
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.raised_by := v_uid;
    new.resolved_at := case when new.status = 'Resolved' then now() end;
  else
    new.created_at := old.created_at;
    new.raised_by := old.raised_by;
    new.org_id := old.org_id; new.site_id := old.site_id; new.study_id := old.study_id;
    new.resolved_at := case
      when new.status = 'Resolved' and old.status is distinct from 'Resolved' then now()
      when new.status = 'Resolved' then old.resolved_at
    end;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists isf_queries_server_stamps on isf_queries;
create trigger isf_queries_server_stamps before insert or update on isf_queries
  for each row execute function isf_queries_server_stamps();

------------------------------------------------------------------------------
-- isf_tickets: created_at, created_by, created_by_email, resolved_at
------------------------------------------------------------------------------
create or replace function isf_tickets_server_stamps() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then return new; end if;
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.created_by := v_uid;
    new.created_by_email := coalesce(jwt_email(), new.created_by_email);
    new.resolved_at := case when new.status = 'Resolved' then now() end;
  else
    new.created_at := old.created_at;
    new.created_by := old.created_by;
    new.created_by_email := old.created_by_email;
    new.org_id := old.org_id; new.site_id := old.site_id; new.study_id := old.study_id;
    new.resolved_at := case
      when new.status = 'Resolved' and old.status is distinct from 'Resolved' then now()
      when new.status = 'Resolved' then old.resolved_at
    end;
  end if;
  return new;
end;
$$;

drop trigger if exists isf_tickets_server_stamps on isf_tickets;
create trigger isf_tickets_server_stamps before insert or update on isf_tickets
  for each row execute function isf_tickets_server_stamps();

------------------------------------------------------------------------------
-- No hard delete of ISF records (rule 9). Applies to every role, the service role included.
------------------------------------------------------------------------------
create or replace function isf_no_delete() returns trigger
language plpgsql as $$
begin
  raise exception 'ISF records cannot be deleted (%). Archive the document instead.', tg_table_name using errcode = '42501';
end;
$$;

drop trigger if exists isf_documents_no_delete on isf_documents;
create trigger isf_documents_no_delete before delete on isf_documents for each row execute function isf_no_delete();
drop trigger if exists isf_queries_no_delete on isf_queries;
create trigger isf_queries_no_delete before delete on isf_queries for each row execute function isf_no_delete();
drop trigger if exists isf_tickets_no_delete on isf_tickets;
create trigger isf_tickets_no_delete before delete on isf_tickets for each row execute function isf_no_delete();

commit;
