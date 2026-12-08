-- Fix 27: the participants table becomes read-only for signed-in users.
-- Before: the policies "org isolation" (ALL) and "site360 study access" (ALL), plus full table grants, let any user of
-- the organisation or study insert, update or delete participant rows directly (status, enrolment, withdrawal) with
-- no reason and no audit entry. Every screen now writes through the audited security definer functions
-- (site360_add_participant, site360_set_participant_status, site360_withdraw_participant, site360_update_participant),
-- which run as the table owner and are not affected by these grants or policies.
-- After: the same two rules allow SELECT only; INSERT/UPDATE/DELETE/TRUNCATE are revoked from authenticated (TRUNCATE
-- ignores RLS), and anon has no access at all. The service role (server jobs, test fixtures) is unchanged.

begin;

drop policy if exists "org isolation" on participants;
create policy "org isolation read" on participants for select to authenticated
  using (org_id = (select user_roles.org_id from user_roles
                   where user_roles.user_id = auth.uid() and user_roles.is_active = true
                   limit 1));

drop policy if exists "site360 study access" on participants;
create policy "site360 study access read" on participants for select to authenticated
  using (site360_can_access_study(org_id, study_id));

revoke all on participants from anon;
revoke insert, update, delete, truncate, trigger, references on participants from authenticated;
grant select on participants to authenticated;

commit;
