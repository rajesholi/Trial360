-- Part 40 — report builder (RPT-05). Plan: docs/part40-plan.md (D193–D197).
-- Saved custom report definitions per organisation: private to the owner or shared with the organisation (sharing
-- needs run_quality_checks). Removed softly; changes audited with the reason; the database stamps times and actors.
-- Running a report reads the source tables as the caller, so no new data access is granted here.

create table if not exists custom_reports (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  owner_id uuid not null default auth.uid(),
  name text not null check (length(trim(name)) between 1 and 120),
  description text check (description is null or length(description) <= 1000),
  shared boolean not null default false,
  definition jsonb not null check (jsonb_typeof(definition) = 'object' and pg_column_size(definition) <= 20000),
  removed_at timestamptz,
  change_reason text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_by uuid,
  updated_at timestamptz,
  row_version integer not null default 1
);
create unique index if not exists custom_reports_name on custom_reports (org_id, owner_id, lower(trim(name))) where removed_at is null;

create or replace function custom_reports_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.owner_id := auth.uid(); new.removed_at := null;
    return new;
  end if;
  if new.owner_id is distinct from old.owner_id then raise exception 'A report''s owner cannot change'; end if;
  if old.removed_at is not null then raise exception 'This report was removed'; end if;
  if new.removed_at is not null then new.removed_at := now(); end if;
  return new;
end;
$$;

alter table custom_reports enable row level security;
revoke delete, truncate on custom_reports from anon, authenticated;
drop trigger if exists custom_reports_a_insert on custom_reports;
create trigger custom_reports_a_insert before insert on custom_reports for each row execute function structure_before_insert();
drop trigger if exists custom_reports_a_update on custom_reports;
create trigger custom_reports_a_update before update on custom_reports for each row execute function structure_before_update();
drop trigger if exists custom_reports_b_guard on custom_reports;
create trigger custom_reports_b_guard before insert or update on custom_reports for each row execute function custom_reports_guard();
drop trigger if exists custom_reports_audit on custom_reports;
create trigger custom_reports_audit after insert or update on custom_reports for each row execute function structure_audit();

drop policy if exists "owner or shared read" on custom_reports;
create policy "owner or shared read" on custom_reports for select to authenticated
  using (org_id = current_org_id() and (owner_id = auth.uid() or shared));
drop policy if exists "users add reports" on custom_reports;
create policy "users add reports" on custom_reports for insert to authenticated
  with check (org_id = current_org_id() and user_has_permission('view_document')
    and (not shared or user_has_permission('run_quality_checks')));
-- The owner changes their report; quality leads also maintain shared ones. Only quality leads may share.
drop policy if exists "owner or quality lead change" on custom_reports;
create policy "owner or quality lead change" on custom_reports for update to authenticated
  using (org_id = current_org_id() and removed_at is null and (owner_id = auth.uid() or (shared and user_has_permission('run_quality_checks'))))
  with check (org_id = current_org_id() and (not shared or user_has_permission('run_quality_checks')));

notify pgrst, 'reload schema';
