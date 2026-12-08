-- Organisation setup runs on the server
--
-- /setup (TMF360) and /site360/setup used to insert organizations, user_roles, sites, studies, site_studies and
-- site_members straight from the browser, with no audit entry, client dates and a policy that let the creator of an
-- organisation update or hard-delete it forever. Both now call one database function each, through
-- POST /api/v1/setup and POST /api/v1/site360/setup:
--
-- * create_organisation()       TMF360: organisation + System Administrator role + default retention policy (RET-01),
--                               and an audit entry. Only for an account made with a TMF360 sign-up link.
-- * create_site360_workspace()  Site360: site organisation + Site Coordinator role + site + first study + link +
--                               membership. Only for an account made with a Site360 sign-up link.
--
-- Each runs once per account (an account that already has a role is refused), in one transaction, with database
-- dates only. Browsers can no longer insert, change or delete organisations, and the user_roles "bootstrap insert"
-- policy, used only by the two old pages, is removed.

create or replace function create_organisation(
  p_name text, p_type text, p_country text, p_full_name text,
  p_retention_years integer, p_retention_trigger text
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_org uuid;
  v_name text := btrim(coalesce(p_name, ''));
  v_full_name text := btrim(coalesce(p_full_name, ''));
begin
  if v_uid is null then raise exception 'Sign in to set up your organisation'; end if;
  -- Two tabs pressing Launch at once still make one organisation.
  perform pg_advisory_xact_lock(hashtext('setup:' || v_uid::text));
  if exists (select 1 from user_roles where user_id = v_uid) then
    raise exception 'Your account already belongs to an organisation';
  end if;
  if not exists (select 1 from signup_tokens where used_by = v_uid) then
    raise exception 'Organisation setup needs a TMF360 sign-up link. Ask the person who invited you for one.';
  end if;

  if length(v_name) < 2 or length(v_name) > 200 then raise exception 'Enter the organisation name (2 to 200 characters)'; end if;
  if p_type is null or p_type not in ('Sponsor', 'CRO', 'Biotech', 'Pharmaceutical', 'Medical Device Manufacturer', 'Academic Institution') then
    raise exception 'Choose an organisation type';
  end if;
  if not exists (select 1 from countries where name = p_country) then raise exception 'Choose a country from the list'; end if;
  if length(v_full_name) < 1 or length(v_full_name) > 200 then raise exception 'Enter your full name'; end if;
  if p_retention_years is null or p_retention_years < 1 or p_retention_years > 100 then
    raise exception 'Retention must be between 1 and 100 years';
  end if;
  if p_retention_trigger is null or p_retention_trigger not in ('study_closeout', 'marketing_authorisation') then
    raise exception 'Choose when the retention period starts';
  end if;

  select email into v_email from auth.users where id = v_uid;

  insert into organizations (name, type, country, created_by)
  values (v_name, p_type, p_country, v_uid)
  returning id into v_org;

  -- Audited by zz_access_audit.
  insert into user_roles (user_id, email, role, full_name, is_active, notifications_enabled, can_upload_download, can_download, org_id)
  values (v_uid, v_email, 'System Administrator', v_full_name, true, true, true, true, v_org);

  -- Organisation default retention (RET-01); structure_before_insert stamps org, author and time, structure_audit audits it.
  insert into retention_policies (org_id, start_trigger, years, change_reason)
  values (v_org, p_retention_trigger, p_retention_years, 'Set at organisation setup');

  insert into audit_trail (user_id, user_email, org_id, action, field_changed, new_value, signature_reason)
  values (v_uid, v_email, v_org, 'organizations.insert', 'organizations:' || v_org,
          jsonb_build_object('name', v_name, 'type', p_type, 'country', p_country)::text, 'Organisation setup');

  return v_org;
end;
$$;

create or replace function create_site360_workspace(
  p_site_name text, p_site_code text, p_country text, p_city text, p_pi_name text, p_pi_email text,
  p_full_name text, p_study_code text, p_protocol text, p_phase text, p_sponsor text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_org uuid;
  v_site uuid;
  v_study uuid;
  v_site_name text := btrim(coalesce(p_site_name, ''));
  v_study_code text := btrim(coalesce(p_study_code, ''));
  v_pi_name text := btrim(coalesce(p_pi_name, ''));
  v_pi_email text := nullif(lower(btrim(coalesce(p_pi_email, ''))), '');
begin
  if v_uid is null then raise exception 'Sign in to set up your site'; end if;
  perform pg_advisory_xact_lock(hashtext('setup:' || v_uid::text));
  if exists (select 1 from user_roles where user_id = v_uid) then
    raise exception 'Your account already belongs to an organisation';
  end if;
  if not exists (select 1 from site360_signup_tokens where used_by = v_uid) then
    raise exception 'Site setup needs a Site360 sign-up link. Ask the person who invited you for one.';
  end if;

  if length(v_site_name) < 2 or length(v_site_name) > 200 then raise exception 'Enter the site name (2 to 200 characters)'; end if;
  if not exists (select 1 from countries where name = p_country) then raise exception 'Choose a country from the list'; end if;
  if length(v_pi_name) < 1 or length(v_pi_name) > 200 then raise exception 'Enter the principal investigator'; end if;
  if v_pi_email is not null and v_pi_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then raise exception 'Enter a valid PI email'; end if;
  if length(v_study_code) < 1 or length(v_study_code) > 50 then raise exception 'Enter the study ID (up to 50 characters)'; end if;
  if p_phase is null or p_phase not in ('Phase I', 'Phase II', 'Phase III', 'Phase IV', 'Observational', 'Device feasibility', 'Device pivotal') then
    raise exception 'Choose a phase';
  end if;

  select email into v_email from auth.users where id = v_uid;

  insert into organizations (name, type, country, created_by)
  values (v_site_name, 'Site', p_country, v_uid)
  returning id into v_org;

  insert into user_roles (user_id, email, role, full_name, is_active, org_id)
  values (v_uid, v_email, 'Site Coordinator', coalesce(nullif(btrim(coalesce(p_full_name, '')), ''), split_part(v_email, '@', 1)), true, v_org);

  insert into sites (org_id, site_name, site_code, country, city, pi_name, pi_email, status, activation_date, created_by)
  values (v_org, v_site_name, nullif(upper(btrim(coalesce(p_site_code, ''))), ''), p_country, nullif(btrim(coalesce(p_city, '')), ''),
          v_pi_name, v_pi_email, 'active', current_date, v_uid)
  returning id into v_site;

  insert into studies (org_id, study_id, protocol, phase, sponsor, status)
  values (v_org, v_study_code, nullif(btrim(coalesce(p_protocol, '')), ''), p_phase, nullif(btrim(coalesce(p_sponsor, '')), ''), 'Active')
  returning id into v_study;

  insert into site_studies (site_id, study_id, org_id, status, activation_date, created_by)
  values (v_site, v_study, v_org, 'Active', current_date, v_uid);

  insert into site_members (site_id, org_id, user_id, role, is_active, email, full_name)
  values (v_site, v_org, v_uid, 'CRC', true, v_email, coalesce(nullif(btrim(coalesce(p_full_name, '')), ''), split_part(v_email, '@', 1)));

  return jsonb_build_object('org_id', v_org, 'site_id', v_site, 'study_id', v_study);
end;
$$;

-- What the setup pages need about the signed-in account: which product's sign-up link made it, the name on that
-- link, and whether the account already has a role. Reads only the caller's own rows.
create or replace function setup_context()
returns table (product text, invited_name text, has_role boolean)
language sql
stable
security definer
set search_path = public
as $$
  select
    case when exists (select 1 from signup_tokens where used_by = auth.uid()) then 'tmf360'
         when exists (select 1 from site360_signup_tokens where used_by = auth.uid()) then 'site360' end,
    coalesce((select org_name from signup_tokens where used_by = auth.uid() order by used_at desc limit 1),
             (select site_name from site360_signup_tokens where used_by = auth.uid() order by used_at desc limit 1)),
    exists (select 1 from user_roles where user_id = auth.uid())
  where auth.uid() is not null;
$$;

revoke execute on function setup_context() from public, anon;
grant execute on function setup_context() to authenticated;

revoke execute on function create_organisation(text, text, text, text, integer, text) from public, anon;
revoke execute on function create_site360_workspace(text, text, text, text, text, text, text, text, text, text, text) from public, anon;
grant execute on function create_organisation(text, text, text, text, integer, text) to authenticated;
grant execute on function create_site360_workspace(text, text, text, text, text, text, text, text, text, text, text) to authenticated;

-- The creator keeps read access (as before); nobody writes organisations from the browser any more.
drop policy if exists "Users see own org" on organizations;
drop policy if exists "creator reads own org" on organizations;
create policy "creator reads own org" on organizations for select using (created_by = auth.uid());
revoke insert, update, delete, truncate on organizations from anon, authenticated;

drop policy if exists "user_roles bootstrap insert" on user_roles;
