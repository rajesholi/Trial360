-- Sign-in fixes for Participant360 and Site360 (found 2026-10-21, broken on DEV and PROD).
--
-- 1. Participant360: participants had no self-read policy, so /participant360/login found no row and signed everyone
--    out. The self-access policies on participant_activities / participant_responses read auth.users, which the
--    authenticated role cannot select, so they failed too. participant_self_ids() matches the signed-in email from the
--    JWT (security definer, no auth.users read). Participants may read their own rows and add responses; responses are
--    never updated or deleted by participants (Rule 9), and received_at_server / created_at are stamped here (Rule 10).
-- 2. Site360: organizations had only "Users see own org" (creator only), so an invited Site Coordinator could not read
--    organizations.type and was refused at sign-in. Active members may now read their own organisation (read only).

create or replace function participant_self_ids()
returns setof uuid
language sql stable security definer
set search_path = public
as $$
  select id from participants
  where email is not null
    and lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
$$;

revoke execute on function participant_self_ids() from public, anon;
grant execute on function participant_self_ids() to authenticated;

drop policy if exists "participant self read" on participants;
create policy "participant self read" on participants
  for select to authenticated
  using (id in (select participant_self_ids()));

drop policy if exists "participant self access" on participant_activities;
drop policy if exists "participant self read" on participant_activities;
create policy "participant self read" on participant_activities
  for select to authenticated
  using (participant_id in (select participant_self_ids()));

drop policy if exists "participant self access" on participant_responses;
drop policy if exists "participant self read" on participant_responses;
drop policy if exists "participant self insert" on participant_responses;
create policy "participant self read" on participant_responses
  for select to authenticated
  using (participant_id in (select participant_self_ids()));
create policy "participant self insert" on participant_responses
  for insert to authenticated
  with check (participant_id in (select participant_self_ids()));

create or replace function participant_responses_stamp()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.received_at_server := now();
  new.created_at := now();
  if new.entered_at_device is not null then
    new.sync_delay_seconds := greatest(0, round(extract(epoch from (now() - new.entered_at_device)))::int);
  end if;
  return new;
end;
$$;

drop trigger if exists participant_responses_stamp on participant_responses;
create trigger participant_responses_stamp
  before insert on participant_responses
  for each row execute function participant_responses_stamp();

drop policy if exists "org members read" on organizations;
create policy "org members read" on organizations
  for select to authenticated
  using (id = current_org_id());

notify pgrst, 'reload schema';
