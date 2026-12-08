-- Part 43 Step A: log of platform-admin reads of client data (/admin console).
-- The admin console reads across organisations through /api/v1/admin/* (service client, platform admins only).
-- Every such call is recorded here: who, which route, which client org, server time. Append-only.
-- Admin ACTIONS on client data go to that client's own audit_trail instead (Part 43 Step B).

create table if not exists admin_access_log (
  id uuid primary key default gen_random_uuid(),
  admin_user_id uuid not null,
  admin_email text not null,
  route text not null,
  target_org_id uuid references organizations(id),
  created_at timestamptz not null default now()
);

create index if not exists admin_access_log_created_idx on admin_access_log (created_at desc);
create index if not exists admin_access_log_org_idx on admin_access_log (target_org_id, created_at desc);

alter table admin_access_log enable row level security;

-- Platform admins can read the log. No INSERT/UPDATE/DELETE policies: rows are written by the server (service role) only.
drop policy if exists "platform admins read admin access log" on admin_access_log;
create policy "platform admins read admin access log" on admin_access_log
  for select using (is_platform_admin());

-- Append-only for everyone, the service role included (append_only() from Part 7).
drop trigger if exists admin_access_log_append_only on admin_access_log;
create trigger admin_access_log_append_only before update or delete on admin_access_log
  for each row execute function append_only();
drop trigger if exists admin_access_log_no_truncate on admin_access_log;
create trigger admin_access_log_no_truncate before truncate on admin_access_log
  for each statement execute function append_only();

comment on table admin_access_log is 'Part 43: every /api/v1/admin/* read by a platform admin. Append-only; server timestamps.';
