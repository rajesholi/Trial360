-- Part 43 Step B: platform support deactivates a user's role in a client organisation, with a reason.
--
-- Why a function: the existing "user_roles platform admin update" policy cannot match any row from an admin's session,
-- because an UPDATE with a WHERE clause also needs the SELECT policies, and those are own-organisation only. So the
-- old /admin Deactivate button changed nothing for other organisations. This function is called by the server
-- (/api/v1/admin/users/:userId/deactivate, platform admins only) with the service role, and does the change and its
-- audit entry in one transaction.
--
-- The admin's email is set as this transaction's JWT email (no user id), so the existing triggers see it:
-- guard_user_role_update treats the change as server-side, and access_audit's "User deactivated" entry names the admin
-- instead of "system". The function then adds the support entry with the admin's user id and the reason.

create or replace function admin_deactivate_user_role(p_role_id uuid, p_admin_id uuid, p_admin_email text, p_reason text)
returns void
language plpgsql security definer set search_path = public as $$
declare
  r user_roles%rowtype;
begin
  if p_reason is null or char_length(btrim(p_reason)) < 3 then
    raise exception 'Give a reason of at least 3 characters' using errcode = '22023';
  end if;
  if not exists (select 1 from admin_users where lower(email) = lower(p_admin_email) and is_active) then
    raise exception 'Not a platform admin' using errcode = '42501';
  end if;

  select * into r from user_roles where id = p_role_id for update;
  if not found then
    raise exception 'User role not found' using errcode = 'P0002';
  end if;
  if not coalesce(r.is_active, false) then
    raise exception 'This user is already inactive' using errcode = '55000';
  end if;

  perform set_config('request.jwt.claims', json_build_object('role', 'service_role', 'email', p_admin_email)::text, true);

  update user_roles set is_active = false where id = p_role_id;

  insert into audit_trail (user_id, user_email, org_id, action, field_changed, old_value, new_value, signature_reason)
  values (p_admin_id, p_admin_email, r.org_id, 'User deactivated by platform support',
          'user_roles:' || coalesce(r.email, r.user_id::text), r.role || ' (active)', r.role || ' (inactive)', btrim(p_reason));
end;
$$;

revoke all on function admin_deactivate_user_role(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function admin_deactivate_user_role(uuid, uuid, text, text) to service_role;

comment on function admin_deactivate_user_role(uuid, uuid, text, text) is
  'Part 43: platform support deactivates one user role with a reason; server (service role) only; audited in the client org chain.';
