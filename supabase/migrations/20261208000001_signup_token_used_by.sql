-- TMF360 sign-up hardening
--
-- Sign-up now runs on the server (POST /api/v1/signup): it checks the token, uses the
-- invited email, spends the token before creating the account, and records which
-- account used it. Browsers no longer spend tokens themselves, so anyone holding a
-- link can no longer burn it without creating an account.
--
-- A new account has no organisation yet, so it has no audit chain to write to; this
-- row (used_at from the database clock, used_by) is the record of the sign-up until
-- /setup creates the organisation.

alter table signup_tokens add column if not exists used_by uuid references auth.users(id);

-- Spends a valid token; returns false if it was already used or has expired.
-- Unchanged body; it is now callable by the server only.
create or replace function use_signup_token(p_token text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  update signup_tokens set used_at = now()
  where token = p_token and used_at is null and expires_at > now();
  return found;
end;
$$;

-- Ties a spent token to the account created with it, or frees it again when the
-- account could not be created. Server only.
create or replace function finish_signup_token(p_token text, p_user uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_user is null then
    update signup_tokens set used_at = null where token = p_token and used_by is null;
  else
    update signup_tokens set used_by = p_user where token = p_token and used_at is not null and used_by is null;
  end if;
end;
$$;

revoke execute on function use_signup_token(text) from public, anon, authenticated;
revoke execute on function finish_signup_token(text, uuid) from public, anon, authenticated;
grant execute on function use_signup_token(text) to service_role;
grant execute on function finish_signup_token(text, uuid) to service_role;

-- Revoking a link (Admin → Token History) is recorded as its own state, with the database clock and the
-- admin who did it, instead of the browser writing used_at. Browsers no longer update tokens at all.
alter table signup_tokens add column if not exists revoked_at timestamptz;
alter table signup_tokens add column if not exists revoked_by text;

drop policy if exists "platform admins update signup tokens" on signup_tokens;
revoke update on signup_tokens from anon, authenticated;

create or replace function check_signup_token(p_token text)
returns table (status text, org_name text, email text)
language sql
stable
security definer
set search_path = public
as $$
  select
    case when t.revoked_at is not null then 'revoked'
         when t.used_at is not null then 'used'
         when t.expires_at < now() then 'expired'
         else 'valid' end,
    t.org_name,
    t.email
  from signup_tokens t
  where t.token = p_token;
$$;

create or replace function use_signup_token(p_token text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  update signup_tokens set used_at = now()
  where token = p_token and used_at is null and revoked_at is null and expires_at > now();
  return found;
end;
$$;

-- Revokes an unused, unexpired link; returns false if it can no longer be revoked. Server only.
create or replace function revoke_signup_token(p_id uuid, p_by text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  update signup_tokens set revoked_at = now(), revoked_by = p_by
  where id = p_id and used_at is null and revoked_at is null and expires_at > now();
  return found;
end;
$$;

grant execute on function check_signup_token(text) to anon, authenticated;
revoke execute on function use_signup_token(text) from public, anon, authenticated;
revoke execute on function revoke_signup_token(uuid, text) from public, anon, authenticated;
grant execute on function revoke_signup_token(uuid, text) to service_role;
