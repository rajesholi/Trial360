-- Trinity AI cost is internal to the Trial360 team (owner decision 2026-12-03; docs/trinity-ai/04-agentic-plan.md,
-- "Hide costs from clients").
--
-- * trinity_usage and trinity_budgets: no client user (organisation admins included) can read them any more. Platform
--   admins (with MFA) read them; the admin console reads through the server (/api/v1/admin/ai-costs).
-- * Monthly limits are set only by the Trial360 team (PUT /api/v1/admin/orgs/:id/ai-limit, service role). Each change
--   is kept in trinity_budget_changes (append-only, server time), which only platform admins read.
-- * Clients get a status without money: trinity_ai_allowance() returns 'ok', 'low' (80% or more used) or 'used_up'.
--   trinity_month_spend() is no longer callable by signed-in users (it returned the dollar spend).
-- * Homepage chat (site_chat_messages): each answer keeps its tokens and estimated cost, platform admins only.

begin;

------------------------------------------------------------------------------
-- Usage: platform admins only
------------------------------------------------------------------------------
drop policy if exists "admins read trinity usage" on trinity_usage;
drop policy if exists "platform admins read trinity usage" on trinity_usage;
create policy "platform admins read trinity usage" on trinity_usage for select to authenticated
  using (is_platform_admin_mfa());

revoke execute on function trinity_month_spend(uuid) from authenticated;

------------------------------------------------------------------------------
-- Limits: set by Trial360 only
------------------------------------------------------------------------------
drop policy if exists "org members read trinity budget" on trinity_budgets;
drop policy if exists "admins set trinity budget" on trinity_budgets;
drop policy if exists "admins change trinity budget" on trinity_budgets;
drop policy if exists "platform admins read trinity budget" on trinity_budgets;
create policy "platform admins read trinity budget" on trinity_budgets for select to authenticated
  using (is_platform_admin_mfa());
revoke insert, update, delete, truncate on trinity_budgets from authenticated;

-- The server (service role) passes updated_by; a signed-in writer is always recorded as themselves.
create or replace function trinity_budgets_stamp() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  return new;
end;
$$;

create table if not exists trinity_budget_changes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  old_limit_usd numeric(10, 2),
  new_limit_usd numeric(10, 2) not null check (new_limit_usd >= 0 and new_limit_usd <= 100000),
  reason text not null check (length(trim(reason)) between 3 and 500),
  changed_by uuid not null,
  changed_by_email text not null,
  created_at timestamptz not null default now()
);
create index if not exists trinity_budget_changes_org on trinity_budget_changes (org_id, created_at desc);
alter table trinity_budget_changes enable row level security;
revoke all on trinity_budget_changes from anon;
revoke insert, update, delete, truncate on trinity_budget_changes from authenticated;
drop policy if exists "platform admins read trinity budget changes" on trinity_budget_changes;
create policy "platform admins read trinity budget changes" on trinity_budget_changes for select to authenticated
  using (is_platform_admin_mfa());

create or replace function trinity_budget_changes_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
    return new;
  end if;
  raise exception 'AI limit changes cannot be changed or deleted';
end;
$$;
drop trigger if exists trinity_budget_changes_guard on trinity_budget_changes;
create trigger trinity_budget_changes_guard before insert or update or delete on trinity_budget_changes
  for each row execute function trinity_budget_changes_guard();

-- One step for the admin console: the new limit and its history row are written together or not at all.
-- Called by the server only (service role) after requireAdminConsole has checked the platform admin.
create or replace function trinity_set_limit(p_org uuid, p_limit numeric, p_reason text, p_by uuid, p_by_email text)
returns numeric
language plpgsql security definer set search_path = public as $$
declare v_old numeric;
begin
  select monthly_limit_usd into v_old from trinity_budgets where org_id = p_org for update;
  insert into trinity_budgets (org_id, monthly_limit_usd, updated_by) values (p_org, p_limit, p_by)
    on conflict (org_id) do update set monthly_limit_usd = excluded.monthly_limit_usd, updated_by = excluded.updated_by;
  insert into trinity_budget_changes (org_id, old_limit_usd, new_limit_usd, reason, changed_by, changed_by_email)
    values (p_org, coalesce(v_old, 50), p_limit, p_reason, p_by, p_by_email);
  return p_limit;
end;
$$;
revoke all on function trinity_set_limit(uuid, numeric, text, uuid, text) from public, anon, authenticated;
grant execute on function trinity_set_limit(uuid, numeric, text, uuid, text) to service_role;

-- What a client may know: whether Trinity can still answer this month. No money.
create or replace function trinity_ai_allowance(p_org uuid) returns text
language sql stable security definer set search_path = public as $$
  with lim as (
    select coalesce((select monthly_limit_usd from trinity_budgets where org_id = p_org), 50) as v
  ), spent as (
    select coalesce(sum(cost_usd), 0) as v from trinity_usage
    where org_id = p_org and created_at >= date_trunc('month', now() at time zone 'utc') at time zone 'utc'
  )
  select case
    when p_org is distinct from current_org_id() then null
    when spent.v >= lim.v then 'used_up'
    when spent.v >= lim.v * 0.8 then 'low'
    else 'ok' end
  from lim, spent
$$;
revoke all on function trinity_ai_allowance(uuid) from public, anon;
grant execute on function trinity_ai_allowance(uuid) to authenticated;

------------------------------------------------------------------------------
-- Homepage chat cost (internal)
------------------------------------------------------------------------------
alter table site_chat_messages add column if not exists input_tokens integer check (input_tokens is null or input_tokens >= 0);
alter table site_chat_messages add column if not exists output_tokens integer check (output_tokens is null or output_tokens >= 0);
alter table site_chat_messages add column if not exists cache_read_tokens integer check (cache_read_tokens is null or cache_read_tokens >= 0);
alter table site_chat_messages add column if not exists cache_write_tokens integer check (cache_write_tokens is null or cache_write_tokens >= 0);
alter table site_chat_messages add column if not exists cost_usd numeric(12, 6) check (cost_usd is null or cost_usd >= 0);

commit;
