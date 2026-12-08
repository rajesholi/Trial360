-- Part 32d (docs/part32-plan.md D136, D137): release notes with validation impact, and evidence-pack requests from the
-- public trust page.
--
-- * system_releases: one row per production release (the git commit), written by a platform operator through the
--   API after the IQ check. Read-only for every signed-in TMF360 user; append-only. Customers' administrators are
--   e-mailed when impact is low or retest (docs/trust/release-management.md).
-- * trust_requests: requests for the NDA evidence pack from /trust. Written by the server only (rate-limited), read
--   by platform operators. Not a demo request: kept apart from demo_requests and site360_demo_requests (Rule 3).

create table if not exists system_releases (
  id uuid primary key default gen_random_uuid(),
  version text not null unique check (version ~ '^[0-9a-f]{7,40}$'),
  released_at timestamptz not null default now(),
  title text not null check (length(trim(title)) between 3 and 200),
  summary text not null check (length(trim(summary)) between 3 and 4000),
  impact text not null check (impact in ('none', 'low', 'retest')),
  requirement_ids text[] not null default '{}' check (array_position(requirement_ids, null) is null),
  affected_controls text check (affected_controls is null or length(affected_controls) <= 500),
  customer_action text check (customer_action is null or length(customer_action) <= 2000),
  iq_result text not null check (iq_result ~ '^PASS [0-9]+/[0-9]+$'),
  created_by uuid,
  created_at timestamptz not null default now()
);

create table if not exists trust_requests (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 2 and 200),
  email text not null check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(email) <= 320),
  company text not null check (length(trim(company)) between 2 and 200),
  job_title text check (job_title is null or length(job_title) <= 200),
  message text check (message is null or length(message) <= 2000),
  ip_hash text,
  created_at timestamptz not null default now()
);
create index if not exists trust_requests_recent on trust_requests (ip_hash, created_at desc);

alter table system_releases enable row level security;
alter table trust_requests enable row level security;
revoke insert, update, delete, truncate on system_releases from anon, authenticated;
revoke all on trust_requests from anon, authenticated;

drop trigger if exists system_releases_append_only on system_releases;
create trigger system_releases_append_only before update or delete on system_releases for each row execute function append_only();
drop trigger if exists trust_requests_append_only on trust_requests;
create trigger trust_requests_append_only before update or delete on trust_requests for each row execute function append_only();

drop policy if exists "signed-in users read releases" on system_releases;
create policy "signed-in users read releases" on system_releases for select to authenticated
  using (exists (select 1 from user_roles r where r.user_id = auth.uid() and r.is_active));
-- trust_requests: no policies; only the server and platform operators (service role) read them.

-- Release notices for administrators.
alter table user_notifications drop constraint if exists user_notifications_kind_check;
alter table user_notifications add constraint user_notifications_kind_check
  check (kind in ('task_overdue', 'export_ready', 'export_failed', 'account_locked', 'release'));
