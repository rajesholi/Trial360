-- Fix 25 (2026-12-05): Trinity guard events. Trinity chat now stays on the study's TMF; questions outside it are
-- declined, and an answer that repeats Trinity's own instructions is stopped (tripwire). Each one is recorded here
-- so the Trial360 team can see who is probing, and the server emails the team (lib/api/trinity-guard.ts).
--
-- * Internal to Trial360: platform admins (with MFA) read; no client user reads or writes. The server inserts with
--   the service role.
-- * Append-only, server time. Rows stay when a test organisation is removed (like the audit trail), so org_id has
--   no foreign key.

begin;

create table if not exists trinity_guard_events (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  study_id uuid not null,
  chat_id uuid,
  user_id uuid not null,
  user_email text,
  kind text not null check (kind in ('declined', 'tripwire')),
  question text not null check (length(question) <= 500),
  model text,
  prompt_version text,
  created_at timestamptz not null default now()
);
create index if not exists trinity_guard_events_user on trinity_guard_events (user_id, created_at desc);
create index if not exists trinity_guard_events_time on trinity_guard_events (created_at desc);

alter table trinity_guard_events enable row level security;
revoke all on trinity_guard_events from anon;
revoke insert, update, delete, truncate on trinity_guard_events from authenticated;
drop policy if exists "platform admins read trinity guard events" on trinity_guard_events;
create policy "platform admins read trinity guard events" on trinity_guard_events for select to authenticated
  using (is_platform_admin_mfa());

create or replace function trinity_guard_events_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
    return new;
  end if;
  raise exception 'Trinity guard events cannot be changed or deleted';
end;
$$;
drop trigger if exists trinity_guard_events_guard on trinity_guard_events;
create trigger trinity_guard_events_guard before insert or update or delete on trinity_guard_events
  for each row execute function trinity_guard_events_guard();

commit;
