-- Part 32e — Part 11 hardening (docs/part32-plan.md D140–D145; docs/trust/part11-matrix.md G1–G4, G9).
--
-- * org_security_settings: account lockout policy (max_failed_attempts, lockout_minutes) and password expiry
--   (password_max_age_days, off when null).
-- * esignature_acknowledgements: each user's acceptance that their electronic signature is the legally binding
--   equivalent of a handwritten signature (§11.10(j), §11.100). Once per statement version; append-only.
-- * signing_sessions: sign-in sessions in which the user has confirmed user ID and password for signing
--   (§11.200(a)(1)). Append-only.
-- * auth_attempts: password checks at sign-in, signing and password change, successful or not; consecutive
--   failures since the last success (24 hours) drive the lockout (§11.300(d)). Append-only.
-- * account_lock_events: lockouts and early unlocks (append-only); the latest event says whether a user is locked.
-- * user_password_changes: every password the user set themselves (invitation, change, reset), for expiry
--   (§11.300(b)). Append-only.
-- All rows are written by the server (service role) after its own checks; users read only their own rows, and
-- administrators read their organisation's lock events.

alter table org_security_settings add column if not exists max_failed_attempts integer not null default 5
  check (max_failed_attempts between 3 and 10);
alter table org_security_settings add column if not exists lockout_minutes integer not null default 30
  check (lockout_minutes between 5 and 1440);
alter table org_security_settings add column if not exists password_max_age_days integer
  check (password_max_age_days is null or password_max_age_days between 30 and 365);

create table if not exists esignature_acknowledgements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  org_id uuid references organizations(id),
  statement_version text not null check (statement_version ~ '^v[0-9]+$'),
  statement_text text not null check (length(statement_text) between 20 and 2000),
  session_id uuid,
  accepted_at timestamptz not null default now(),
  unique (user_id, statement_version)
);

create table if not exists signing_sessions (
  session_id uuid primary key,
  user_id uuid not null,
  confirmed_at timestamptz not null default now()
);

create table if not exists auth_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  kind text not null check (kind in ('sign_in', 'signature', 'signing_identity', 'password_change')),
  success boolean not null,
  attempted_at timestamptz not null default now()
);
create index if not exists auth_attempts_user on auth_attempts (user_id, attempted_at desc);

create table if not exists account_lock_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  org_id uuid references organizations(id),
  event text not null check (event in ('locked', 'unlocked')),
  locked_until timestamptz,
  failures integer,
  reason text check (reason is null or length(reason) <= 500),
  actor_id uuid,
  created_at timestamptz not null default now(),
  check ((event = 'locked') = (locked_until is not null))
);
create index if not exists account_lock_events_user on account_lock_events (user_id, created_at desc);

create table if not exists user_password_changes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  method text not null check (method in ('invitation', 'self_service', 'reset', 'expired_change')),
  changed_at timestamptz not null default now()
);
create index if not exists user_password_changes_user on user_password_changes (user_id, changed_at desc);

-- Append-only and server-written.
do $$
declare t text;
begin
  foreach t in array array['esignature_acknowledgements', 'signing_sessions', 'auth_attempts', 'account_lock_events', 'user_password_changes'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke insert, update, delete, truncate on %I from anon, authenticated', t);
    execute format('drop trigger if exists %I on %I', t || '_append_only', t);
    execute format('create trigger %I before update or delete on %I for each row execute function append_only()', t || '_append_only', t);
  end loop;
end $$;

drop policy if exists "own acknowledgements" on esignature_acknowledgements;
create policy "own acknowledgements" on esignature_acknowledgements for select using (user_id = auth.uid());
drop policy if exists "own password changes" on user_password_changes;
create policy "own password changes" on user_password_changes for select using (user_id = auth.uid());
drop policy if exists "own or administered lock events" on account_lock_events;
create policy "own or administered lock events" on account_lock_events for select
  using (user_id = auth.uid() or (org_id is not null and has_org_permission(org_id, 'manage_roles')));
-- signing_sessions and auth_attempts: no policies, so only the server reads them.

-- Lockout notices for administrators.
alter table user_notifications drop constraint if exists user_notifications_kind_check;
alter table user_notifications add constraint user_notifications_kind_check
  check (kind in ('task_overdue', 'export_ready', 'export_failed', 'account_locked'));

------------------------------------------------------------------------------
-- Server-only helpers (service role)
------------------------------------------------------------------------------

-- Account by e-mail, for sign-in and reset (never exposed to browsers: it would reveal which addresses exist).
create or replace function auth_user_by_email(p_email text)
returns table (user_id uuid, email text, created_at timestamptz, is_sso boolean)
language sql stable security definer set search_path = public, auth as $$
  select u.id, u.email::text, u.created_at, coalesce(u.is_sso_user, false)
  from auth.users u where lower(u.email) = lower(trim(p_email)) limit 1;
$$;

-- The strictest policy across the user's active organisations (defaults when an organisation has no settings).
create or replace function effective_security_policy(p_user uuid)
returns table (max_failed_attempts integer, lockout_minutes integer, password_max_age_days integer, org_id uuid)
language sql stable security definer set search_path = public as $$
  with orgs as (
    select r.org_id, coalesce(s.max_failed_attempts, 5) as attempts, coalesce(s.lockout_minutes, 30) as minutes,
           s.password_max_age_days as max_age
    from user_roles r left join org_security_settings s on s.org_id = r.org_id
    where r.user_id = p_user and r.is_active
  )
  select coalesce(min(attempts), 5), coalesce(max(minutes), 30), min(max_age),
         (select o.org_id from orgs o order by o.attempts, o.minutes desc limit 1)
  from orgs;
$$;

-- Consecutive failed password checks within 24 hours since the last success, lock or unlock (a lock or an early
-- unlock starts the count again).
create or replace function auth_failure_count(p_user uuid)
returns integer language sql stable security definer set search_path = public as $$
  select count(*)::integer from auth_attempts a
  where a.user_id = p_user and not a.success and a.attempted_at > now() - interval '24 hours'
    and a.attempted_at > greatest(
      coalesce((select max(s.attempted_at) from auth_attempts s where s.user_id = p_user and s.success), '-infinity'),
      coalesce((select max(e.created_at) from account_lock_events e where e.user_id = p_user), '-infinity'));
$$;

-- Locked until (null when not locked): the latest lock event, if it is a lock that has not expired.
create or replace function account_locked_until(p_user uuid)
returns timestamptz language sql stable security definer set search_path = public as $$
  select case when e.event = 'locked' and e.locked_until > now() then e.locked_until end
  from account_lock_events e where e.user_id = p_user order by e.created_at desc limit 1;
$$;

-- When the user last set their own password (account creation when never recorded).
create or replace function password_set_at(p_user uuid)
returns timestamptz language sql stable security definer set search_path = public, auth as $$
  select coalesce((select max(c.changed_at) from user_password_changes c where c.user_id = p_user),
                  (select u.created_at from auth.users u where u.id = p_user));
$$;

do $$
declare f text;
begin
  foreach f in array array['auth_user_by_email(text)', 'effective_security_policy(uuid)', 'auth_failure_count(uuid)',
                           'account_locked_until(uuid)', 'password_set_at(uuid)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
