-- Part 42b2 — Trinity look-up tools: usage, monthly limit, answer feedback (docs/part42-plan.md).
-- * trinity_usage: every Trinity model call (chat answers, inspection runs) with tokens and an estimated cost.
--   Written by the server only; organisation admins read it. Append-only.
-- * trinity_budgets: monthly AI limit per organisation (USD, estimate), default 50. Changed by admins, audited.
-- * trinity_feedback: thumbs up / down on a Trinity answer, by the person who asked it.

begin;

------------------------------------------------------------------------------
-- Usage
------------------------------------------------------------------------------
create table if not exists trinity_usage (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  study_id uuid references studies(id),
  user_id uuid not null,
  kind text not null check (kind in ('chat', 'inspection')),
  chat_id uuid,
  model text not null,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  cache_read_tokens integer not null default 0,
  cache_write_tokens integer not null default 0,
  lookups integer not null default 0,
  cost_usd numeric(12, 6) not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists trinity_usage_org_month on trinity_usage (org_id, created_at desc);

alter table trinity_usage enable row level security;
revoke all on trinity_usage from anon;
revoke insert, update, delete, truncate on trinity_usage from authenticated;
drop policy if exists "admins read trinity usage" on trinity_usage;
create policy "admins read trinity usage" on trinity_usage for select to authenticated
  using (org_id = current_org_id() and has_org_permission(current_org_id(), 'manage_roles'));

create or replace function trinity_usage_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
    return new;
  end if;
  raise exception 'AI usage records cannot be changed or deleted';
end;
$$;
drop trigger if exists trinity_usage_guard on trinity_usage;
create trigger trinity_usage_guard before insert or update or delete on trinity_usage
  for each row execute function trinity_usage_guard();

-- Spend so far this calendar month (UTC), for the limit check. Any member may ask for their own organisation.
create or replace function trinity_month_spend(p_org uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(cost_usd), 0) from trinity_usage
  where org_id = p_org and p_org = current_org_id() and created_at >= date_trunc('month', now() at time zone 'utc') at time zone 'utc'
$$;
revoke all on function trinity_month_spend(uuid) from public, anon;
grant execute on function trinity_month_spend(uuid) to authenticated;

------------------------------------------------------------------------------
-- Monthly limit
------------------------------------------------------------------------------
create table if not exists trinity_budgets (
  org_id uuid primary key references organizations(id),
  monthly_limit_usd numeric(10, 2) not null default 50 check (monthly_limit_usd >= 0 and monthly_limit_usd <= 100000),
  updated_by uuid,
  updated_at timestamptz not null default now()
);
alter table trinity_budgets enable row level security;
revoke all on trinity_budgets from anon;
revoke delete, truncate on trinity_budgets from authenticated;
drop policy if exists "org members read trinity budget" on trinity_budgets;
create policy "org members read trinity budget" on trinity_budgets for select to authenticated
  using (org_id = current_org_id());
drop policy if exists "admins set trinity budget" on trinity_budgets;
create policy "admins set trinity budget" on trinity_budgets for insert to authenticated
  with check (org_id = current_org_id() and has_org_permission(current_org_id(), 'manage_roles'));
drop policy if exists "admins change trinity budget" on trinity_budgets;
create policy "admins change trinity budget" on trinity_budgets for update to authenticated
  using (org_id = current_org_id() and has_org_permission(current_org_id(), 'manage_roles'))
  with check (org_id = current_org_id());

create or replace function trinity_budgets_stamp() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;
drop trigger if exists trinity_budgets_stamp on trinity_budgets;
create trigger trinity_budgets_stamp before insert or update on trinity_budgets
  for each row execute function trinity_budgets_stamp();

------------------------------------------------------------------------------
-- Answer feedback
------------------------------------------------------------------------------
create table if not exists trinity_feedback (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  study_id uuid not null references studies(id),
  chat_id uuid not null,
  message_index integer not null check (message_index >= 0),
  user_id uuid not null default auth.uid(),
  rating text not null check (rating in ('up', 'down')),
  comment text check (comment is null or length(comment) <= 2000),
  model text,
  prompt_version text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (chat_id, message_index, user_id)
);
alter table trinity_feedback enable row level security;
revoke all on trinity_feedback from anon;
revoke delete, truncate on trinity_feedback from authenticated;
drop policy if exists "own trinity feedback" on trinity_feedback;
create policy "own trinity feedback" on trinity_feedback for select to authenticated
  using (org_id = current_org_id() and (user_id = auth.uid() or has_org_permission(current_org_id(), 'run_quality_checks')));
drop policy if exists "add own trinity feedback" on trinity_feedback;
create policy "add own trinity feedback" on trinity_feedback for insert to authenticated
  with check (user_id = auth.uid() and org_id = current_org_id() and can_access_study_id(study_id));
drop policy if exists "change own trinity feedback" on trinity_feedback;
create policy "change own trinity feedback" on trinity_feedback for update to authenticated
  using (user_id = auth.uid() and org_id = current_org_id())
  with check (user_id = auth.uid() and org_id = current_org_id());

create or replace function trinity_feedback_stamp() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
  else
    new.created_at := old.created_at;
    new.user_id := old.user_id; new.chat_id := old.chat_id; new.message_index := old.message_index;
    new.org_id := old.org_id; new.study_id := old.study_id;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists trinity_feedback_stamp on trinity_feedback;
create trigger trinity_feedback_stamp before insert or update on trinity_feedback
  for each row execute function trinity_feedback_stamp();

commit;
