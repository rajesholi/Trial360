-- Fix 11 (docs/fix11-multipart-plan.md F11-D1..D4): an export, archive or transfer package is 1..N parts, each a
-- self-contained ZIP no larger than the storage upload limit allows. One row per stored part, written by the server
-- (service role) only. Rows are append-only; the only change allowed is stamping removed_at when the nightly job
-- deletes an expired part's file (the row, its hash and size stay as the record).

alter table export_jobs add column if not exists part_count integer not null default 1;

create table if not exists export_job_parts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  job_id uuid not null references export_jobs(id) on delete cascade,
  part_no integer not null check (part_no >= 1),
  file_path text not null,
  file_size bigint not null check (file_size >= 0),
  file_count integer not null check (file_count >= 0),
  file_hash text not null check (file_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  removed_at timestamptz,
  unique (job_id, part_no)
);
create index if not exists export_job_parts_job on export_job_parts (job_id, part_no);

alter table export_job_parts enable row level security;
revoke insert, update, delete, truncate on export_job_parts from anon, authenticated;
-- Whoever may read the job (requester, or study auditors) may read its parts: export_jobs RLS applies in the subquery.
drop policy if exists "read parts of visible export jobs" on export_job_parts;
create policy "read parts of visible export jobs" on export_job_parts for select
  using (exists (select 1 from export_jobs j where j.id = export_job_parts.job_id));

create or replace function export_job_parts_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();   -- server timestamp (Rule 10)
    new.removed_at := null;
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if old.removed_at is null and new.removed_at is not null
       and (new.id, new.org_id, new.job_id, new.part_no, new.file_path, new.file_size, new.file_count, new.file_hash, new.created_at)
           is not distinct from (old.id, old.org_id, old.job_id, old.part_no, old.file_path, old.file_size, old.file_count, old.file_hash, old.created_at) then
      new.removed_at := now();
      return new;
    end if;
    raise exception 'export_job_parts rows are append-only (only removed_at may be set, once)';
  end if;
  -- A part row goes only with its job (cascade from export_jobs, which users cannot delete): the job is already gone.
  if tg_op = 'DELETE' and not exists (select 1 from export_jobs where id = old.job_id) then
    return old;
  end if;
  raise exception 'export_job_parts rows are append-only';
end $$;

drop trigger if exists export_job_parts_guard on export_job_parts;
create trigger export_job_parts_guard before insert or update or delete on export_job_parts
  for each row execute function export_job_parts_guard();
drop trigger if exists export_job_parts_no_truncate on export_job_parts;
create trigger export_job_parts_no_truncate before truncate on export_job_parts
  for each statement execute function export_job_parts_guard();
