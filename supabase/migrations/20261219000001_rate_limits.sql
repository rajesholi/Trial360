-- OWASP A06 (docs/trust/owasp-self-assessment.md action 5): per-user rate limits on AI, export and upload routes.
-- rate_events is security telemetry, not GxP data: one row per limited call, server-stamped, append-only.
-- Only the service role reads or writes it, through rate_take().

create table if not exists rate_events (
  id uuid primary key default gen_random_uuid(),
  -- Plain uuid, no foreign key: rows are append-only, so a key would block test-fixture organisation cleanup.
  org_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid not null,
  bucket text not null check (bucket ~ '^[a-z0-9_.-]{1,64}$')
);

create index if not exists rate_events_user_bucket_time on rate_events (created_by, bucket, created_at desc);

alter table rate_events enable row level security;
-- No policies: browsers can neither read nor write. The service role bypasses RLS.
revoke all on rate_events from anon, authenticated;

create or replace function rate_events_append_only() returns trigger language plpgsql as $$
begin
  raise exception 'rate_events is append-only';
end $$;

drop trigger if exists rate_events_append_only on rate_events;
create trigger rate_events_append_only before update or delete on rate_events
  for each row execute function rate_events_append_only();

drop trigger if exists rate_events_no_truncate on rate_events;
create trigger rate_events_no_truncate before truncate on rate_events
  for each statement execute function rate_events_append_only();

-- Counts the caller's calls in the window and records this one, atomically per (user, bucket).
-- Returns 0 when allowed, otherwise the seconds until the oldest call in the window expires.
create or replace function rate_take(p_user uuid, p_bucket text, p_max int, p_window_seconds int, p_org uuid default null)
returns int language plpgsql security definer set search_path = public as $$
declare
  n int;
  oldest timestamptz;
begin
  if p_user is null or p_max < 1 or p_window_seconds < 1 then
    raise exception 'rate_take: invalid arguments';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user::text || ':' || p_bucket, 0));
  select count(*), min(created_at) into n, oldest
    from rate_events
   where created_by = p_user and bucket = p_bucket
     and created_at > now() - make_interval(secs => p_window_seconds);
  if n >= p_max then
    return greatest(1, ceil(extract(epoch from (oldest + make_interval(secs => p_window_seconds) - now())))::int);
  end if;
  insert into rate_events (org_id, created_by, bucket) values (p_org, p_user, p_bucket);
  return 0;
end $$;

revoke all on function rate_take(uuid, text, int, int, uuid) from public, anon, authenticated;
grant execute on function rate_take(uuid, text, int, int, uuid) to service_role;
