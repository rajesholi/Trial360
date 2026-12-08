-- Part 45: server-only lookup used when a participant activates an invite.
-- Finds an existing login with the invite's email and says whether it is a staff account (user_roles or
-- admin_users), so the server never takes over a staff login for a participant.
create or replace function p360_login_by_email(p_email text)
returns table (auth_user_id uuid, is_staff boolean)
language sql stable security definer set search_path = public, auth as $$
  select u.id,
         exists (select 1 from public.user_roles r where r.user_id = u.id)
         or exists (select 1 from public.admin_users a where lower(a.email) = lower(u.email))
  from auth.users u
  where lower(u.email) = lower(trim(p_email))
  limit 1
$$;

revoke execute on function p360_login_by_email(text) from public, anon, authenticated;
grant execute on function p360_login_by_email(text) to service_role;
