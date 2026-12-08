-- Part 44: two-factor sign-in is required for platform admins.
-- The server already refuses /api/v1/admin/* (and the other platform-admin routes) unless the session passed the
-- authenticator-code step (aal2). Here the database does the same for the rows the admin portals read or change
-- directly with the admin's session (demo requests, sign-up links, Site360 tickets and sites, …).
--
-- is_platform_admin() itself is unchanged: it still means "this account is a platform operator" and is used by
-- blog_role() and guard_user_role_update(). The new is_platform_admin_mfa() adds "and this session used its second
-- factor". The six Site360 policies that compared admin_users.email to the JWT email by hand now use it too.

create or replace function is_platform_admin_mfa() returns boolean
language sql stable security definer set search_path = public as $$
  select is_platform_admin() and coalesce(auth.jwt() ->> 'aal', '') = 'aal2';
$$;
revoke all on function is_platform_admin_mfa() from public, anon;
grant execute on function is_platform_admin_mfa() to authenticated, service_role;

alter policy "platform admins read demo requests" on demo_requests using (is_platform_admin_mfa());
alter policy "platform admins update demo requests" on demo_requests using (is_platform_admin_mfa()) with check (is_platform_admin_mfa());
alter policy "platform admins read signup tokens" on signup_tokens using (is_platform_admin_mfa());
alter policy "platform admins read admin access log" on admin_access_log using (is_platform_admin_mfa());
alter policy "user_roles platform admin update" on user_roles using (is_platform_admin_mfa()) with check (is_platform_admin_mfa());
alter policy "org members read ticket replies" on support_ticket_replies using (org_id = current_org_id() or is_platform_admin_mfa());

alter policy "admins can view all site360_demo_requests" on site360_demo_requests using (is_platform_admin_mfa());
alter policy "admins can update all site360_demo_requests" on site360_demo_requests using (is_platform_admin_mfa());
alter policy "admins can view all site360_signup_tokens" on site360_signup_tokens using (is_platform_admin_mfa());
alter policy "admins can view all site360_support_tickets" on site360_support_tickets using (is_platform_admin_mfa());
alter policy "admins can update all site360_support_tickets" on site360_support_tickets using (is_platform_admin_mfa());
alter policy "admins can view all sites" on sites using (is_platform_admin_mfa());

comment on function is_platform_admin_mfa() is 'Part 44: a platform admin whose session passed two-factor sign-in (aal2).';
