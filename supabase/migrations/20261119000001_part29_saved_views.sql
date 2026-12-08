-- Part 29 — saved Navigator views per user (NAV-09). Plan: docs/part29-plan.md (D115).
-- A view is private to its owner, belongs to one study and is removed softly. The database stamps the times.

create table if not exists navigator_saved_views (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  study_id uuid not null references studies(id),
  user_id uuid not null default auth.uid(),
  name text not null check (length(trim(name)) between 1 and 80),
  view jsonb not null check (jsonb_typeof(view) = 'object' and pg_column_size(view) <= 20000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  removed_at timestamptz
);
create unique index if not exists navigator_saved_views_name on navigator_saved_views (user_id, study_id, lower(trim(name))) where removed_at is null;
alter table navigator_saved_views enable row level security;
revoke delete, truncate on navigator_saved_views from anon, authenticated;

drop policy if exists "owners read their views" on navigator_saved_views;
create policy "owners read their views" on navigator_saved_views for select
  using (user_id = auth.uid() and org_id = current_org_id() and can_access_study_id(study_id));
drop policy if exists "owners add views" on navigator_saved_views;
create policy "owners add views" on navigator_saved_views for insert
  with check (user_id = auth.uid() and org_id = current_org_id() and can_access_study_id(study_id));
drop policy if exists "owners change views" on navigator_saved_views;
create policy "owners change views" on navigator_saved_views for update
  using (user_id = auth.uid() and org_id = current_org_id() and removed_at is null)
  with check (user_id = auth.uid() and org_id = current_org_id());

-- Server timestamps; owner, study and creation time never change; a removed view stays removed.
create or replace function navigator_saved_views_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now(); new.updated_at := now(); new.removed_at := null;
    return new;
  end if;
  if new.user_id is distinct from old.user_id or new.org_id is distinct from old.org_id or new.study_id is distinct from old.study_id
     or new.created_at is distinct from old.created_at then
    raise exception 'A saved view''s owner and study cannot change';
  end if;
  if old.removed_at is not null then raise exception 'This view was removed'; end if;
  new.updated_at := now();
  if new.removed_at is not null then new.removed_at := now(); end if;
  return new;
end;
$$;
drop trigger if exists navigator_saved_views_a_guard on navigator_saved_views;
create trigger navigator_saved_views_a_guard before insert or update on navigator_saved_views for each row execute function navigator_saved_views_guard();
