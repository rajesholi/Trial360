-- Site360 sign-up hardening + admin data fixes
--
-- 1. site360_signup_tokens gets the same model as TMF360's signup_tokens (20261208000001):
--    visitors check one link through a function, the server spends it and creates the account,
--    revoking is its own state. Removes the "system admin only" policy that let ANY organisation's
--    System Administrator read and edit every Site360 link, and the full table grants to anon.
--    (Row security had also blocked visitors from reading their own link, so the old page always
--    showed "Invalid Invitation".)
-- 2. demo_requests / site360_demo_requests: only platform admins read and update leads (before:
--    any signed-in user for TMF360; any organisation's System Administrator for Site360).
--    The public forms keep insert.
-- 3. Server timestamps: resolved_at / confirmed_at / confirmed_by are stamped by the database when the
--    status changes; values sent by the browser are ignored. admin_users.last_login via a function.

------------------------------------------------------------------------------
-- 1. Site360 sign-up links
------------------------------------------------------------------------------
alter table site360_signup_tokens add column if not exists used_at timestamptz;
alter table site360_signup_tokens add column if not exists used_by uuid references auth.users(id);
alter table site360_signup_tokens add column if not exists revoked_at timestamptz;
alter table site360_signup_tokens add column if not exists revoked_by text;

drop policy if exists "system admin only" on site360_signup_tokens;
drop policy if exists "admins can update all site360_signup_tokens" on site360_signup_tokens;
revoke all on site360_signup_tokens from anon;
revoke insert, update, delete, truncate, references, trigger on site360_signup_tokens from authenticated;
-- Kept: "admins can view all site360_signup_tokens" (platform admins list links in /site360/admin).

create or replace function check_site360_signup_token(p_token text)
returns table (status text, site_name text, email text)
language sql
stable
security definer
set search_path = public
as $$
  select
    case when t.revoked_at is not null then 'revoked'
         when t.used or t.used_at is not null then 'used'
         when t.expires_at < now() then 'expired'
         else 'valid' end,
    t.site_name,
    t.email
  from site360_signup_tokens t
  where t.token = p_token;
$$;

create or replace function use_site360_signup_token(p_token text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  update site360_signup_tokens set used = true, used_at = now()
  where token = p_token and coalesce(used, false) = false and used_at is null and revoked_at is null
    and (expires_at is null or expires_at > now());
  return found;
end;
$$;

create or replace function finish_site360_signup_token(p_token text, p_user uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_user is null then
    update site360_signup_tokens set used = false, used_at = null where token = p_token and used_by is null;
  else
    update site360_signup_tokens set used_by = p_user where token = p_token and used_at is not null and used_by is null;
  end if;
end;
$$;

create or replace function revoke_site360_signup_token(p_id uuid, p_by text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  update site360_signup_tokens set revoked_at = now(), revoked_by = p_by
  where id = p_id and coalesce(used, false) = false and used_at is null and revoked_at is null
    and (expires_at is null or expires_at > now());
  return found;
end;
$$;

grant execute on function check_site360_signup_token(text) to anon, authenticated;
revoke execute on function use_site360_signup_token(text) from public, anon, authenticated;
revoke execute on function finish_site360_signup_token(text, uuid) from public, anon, authenticated;
revoke execute on function revoke_site360_signup_token(uuid, text) from public, anon, authenticated;
grant execute on function use_site360_signup_token(text) to service_role;
grant execute on function finish_site360_signup_token(text, uuid) to service_role;
grant execute on function revoke_site360_signup_token(uuid, text) to service_role;

------------------------------------------------------------------------------
-- 2. Demo requests: platform admins only (public forms still insert)
------------------------------------------------------------------------------
drop policy if exists "authenticated can read demo requests" on demo_requests;
drop policy if exists "authenticated can update demo requests" on demo_requests;
drop policy if exists "authenticated users can read demo requests" on demo_requests;
drop policy if exists "authenticated users can update demo requests" on demo_requests;
drop policy if exists "platform admins read demo requests" on demo_requests;
create policy "platform admins read demo requests" on demo_requests for select to authenticated
  using (is_platform_admin());
drop policy if exists "platform admins update demo requests" on demo_requests;
create policy "platform admins update demo requests" on demo_requests for update to authenticated
  using (is_platform_admin()) with check (is_platform_admin());
revoke delete, truncate on demo_requests from anon, authenticated;
revoke select, update on demo_requests from anon;

drop policy if exists "admin read" on site360_demo_requests;
revoke delete, truncate on site360_demo_requests from anon, authenticated;
revoke select, update on site360_demo_requests from anon;

------------------------------------------------------------------------------
-- 3. Server timestamps on status changes
------------------------------------------------------------------------------
-- Tickets: resolved_at follows the status; whatever the browser sent is ignored.
create or replace function stamp_ticket_resolved()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.resolved_at := case when new.status = 'Resolved' then now() else null end;
  elsif new.status is distinct from old.status then
    new.resolved_at := case when new.status = 'Resolved' then now() else null end;
  else
    new.resolved_at := old.resolved_at;
  end if;
  return new;
end;
$$;

drop trigger if exists stamp_resolved on support_tickets;
create trigger stamp_resolved before insert or update on support_tickets
  for each row execute function stamp_ticket_resolved();
drop trigger if exists stamp_resolved on site360_support_tickets;
create trigger stamp_resolved before insert or update on site360_support_tickets
  for each row execute function stamp_ticket_resolved();

-- Demo requests: confirmed_at / confirmed_by come from the database clock and the signed-in admin.
create or replace function stamp_demo_confirmed()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.confirmed_at := null;
    new.confirmed_by := null;
  elsif new.status is distinct from old.status then
    if new.status = 'Confirmed' then
      new.confirmed_at := now();
      new.confirmed_by := coalesce(auth.jwt() ->> 'email', new.confirmed_by);
    else
      new.confirmed_at := null;
      new.confirmed_by := null;
    end if;
  else
    new.confirmed_at := old.confirmed_at;
    new.confirmed_by := old.confirmed_by;
  end if;
  return new;
end;
$$;

drop trigger if exists stamp_confirmed on demo_requests;
create trigger stamp_confirmed before insert or update on demo_requests
  for each row execute function stamp_demo_confirmed();
drop trigger if exists stamp_confirmed on site360_demo_requests;
create trigger stamp_confirmed before insert or update on site360_demo_requests
  for each row execute function stamp_demo_confirmed();

-- Admin portal login stamp (admin_users has no update policy; browsers could never write it).
create or replace function record_admin_login()
returns void
language sql
security definer
set search_path = public
as $$
  update admin_users set last_login = now()
  where lower(email) = lower(auth.jwt() ->> 'email') and is_active = true;
$$;
revoke execute on function record_admin_login() from public, anon;
grant execute on function record_admin_login() to authenticated;
