-- Part 38 — Trial360 blog (docs/part38-plan.md D1–D8).
--
-- Platform content, not tenant data: no org_id and no audit_trail rows (D4). The house rules still hold: server
-- timestamps, row_version, soft delete only, and a revision row for every save.
--
-- Who can do what (D2, D3):
--   anyone (anon)  reads published, not deleted posts and the active authors' public names
--   writer         creates posts, edits own drafts and posts in review, sends them for review
--   editor         edits any post, publishes, unpublishes, deletes (soft), manages authors
-- Platform admins (admin_users) are always editors.

------------------------------------------------------------------------------
-- 1. Tables
------------------------------------------------------------------------------

create table if not exists blog_authors (
  id uuid primary key default gen_random_uuid(),
  email text not null check (email = lower(trim(email)) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  display_name text not null check (length(trim(display_name)) between 2 and 120),
  title text check (title is null or length(title) <= 160),
  bio text check (bio is null or length(bio) <= 1000),
  role text not null default 'writer' check (role in ('writer', 'editor')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
create unique index if not exists blog_authors_email on blog_authors (email);

create table if not exists blog_posts (
  id uuid primary key default gen_random_uuid(),
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 120),
  title text not null check (length(trim(title)) between 3 and 200),
  summary text not null default '' check (length(summary) <= 400),
  body_md text not null default '' check (length(body_md) <= 200000),
  cover_image_url text check (cover_image_url is null or cover_image_url ~ '^https://'),
  tags text[] not null default '{}' check (cardinality(tags) <= 10),
  status text not null default 'draft' check (status in ('draft', 'in_review', 'published')),
  author_id uuid not null references blog_authors(id),
  published_at timestamptz,
  published_by uuid,
  row_version int not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  deleted_at timestamptz,
  deleted_by text,
  deleted_by_id uuid,
  deletion_reason text,
  pre_deletion_status text
);
create unique index if not exists blog_posts_slug on blog_posts (slug) where deleted_at is null;
create index if not exists blog_posts_published on blog_posts (published_at desc) where status = 'published' and deleted_at is null;

create table if not exists blog_post_revisions (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references blog_posts(id),
  row_version int not null,
  status text not null,
  title text not null,
  summary text not null,
  body_md text not null,
  cover_image_url text,
  tags text[] not null,
  deleted_at timestamptz,
  changed_by uuid,
  changed_by_email text,
  created_at timestamptz not null default now()
);
create index if not exists blog_post_revisions_post on blog_post_revisions (post_id, row_version desc);

------------------------------------------------------------------------------
-- 2. Role of the signed-in user
------------------------------------------------------------------------------

create or replace function blog_role() returns text
language sql stable security definer set search_path = public as $$
  select case
    when is_platform_admin() then 'editor'
    else (select role from blog_authors where email = lower(jwt_email()) and is_active limit 1)
  end
$$;

create or replace function blog_author_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from blog_authors where email = lower(jwt_email()) and is_active limit 1
$$;

------------------------------------------------------------------------------
-- 3. Triggers: server time, row_version, editorial rules, revisions
------------------------------------------------------------------------------

create or replace function blog_authors_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.created_by := auth.uid();
  else
    new.created_at := old.created_at;
    new.created_by := old.created_by;
    new.email := old.email;
    -- Authors change their own name, title and bio; only an editor changes roles and access.
    if auth.uid() is not null and blog_role() is distinct from 'editor' then
      new.role := old.role;
      new.is_active := old.is_active;
    end if;
  end if;
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;
drop trigger if exists blog_authors_stamp on blog_authors;
create trigger blog_authors_stamp before insert or update on blog_authors for each row execute function blog_authors_stamp();

create or replace function blog_posts_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  r text := blog_role();
  me uuid := blog_author_id();
begin
  -- Service role (no JWT) and migrations bypass the editorial rules but still get server time.
  if auth.uid() is not null then
    if r is null then raise exception 'Not a blog author'; end if;

    if tg_op = 'INSERT' then
      if r = 'writer' or new.author_id is null then new.author_id := me; end if;
      if new.author_id is null then raise exception 'Add yourself as a blog author first'; end if;
      if r = 'writer' and new.status = 'published' then raise exception 'Only an editor can publish'; end if;
    else
      if old.deleted_at is not null then raise exception 'This post was deleted'; end if;
      if r = 'writer' then
        if old.author_id is distinct from me then raise exception 'Writers edit only their own posts'; end if;
        if old.status = 'published' then raise exception 'A published post is changed by an editor'; end if;
        if new.status = 'published' then raise exception 'Only an editor can publish'; end if;
        if new.author_id is distinct from old.author_id then raise exception 'Only an editor can change the author'; end if;
        if new.deleted_at is not null then raise exception 'Only an editor can delete a post'; end if;
      end if;
    end if;
  end if;

  if tg_op = 'INSERT' then
    new.created_at := now();
    new.created_by := auth.uid();
    new.row_version := 1;
    new.deleted_at := null; new.deleted_by := null; new.deleted_by_id := null;
    new.deletion_reason := null; new.pre_deletion_status := null;
  else
    new.created_at := old.created_at;
    new.created_by := old.created_by;
    new.row_version := old.row_version + 1;
    if new.deleted_at is not null and old.deleted_at is null then
      if coalesce(length(trim(new.deletion_reason)), 0) < 3 then raise exception 'Give a reason for deleting'; end if;
      new.deleted_at := now();
      new.deleted_by_id := auth.uid();
      new.deleted_by := jwt_email();
      new.pre_deletion_status := old.status;
    end if;
  end if;

  if new.status = 'published' and (tg_op = 'INSERT' or old.status <> 'published') then
    -- First publication keeps its date when a post is unpublished and published again.
    new.published_at := coalesce(case when tg_op = 'UPDATE' then old.published_at end, now());
    new.published_by := auth.uid();
  elsif tg_op = 'UPDATE' then
    new.published_at := old.published_at;
    new.published_by := old.published_by;
  else
    new.published_at := null;
    new.published_by := null;
  end if;

  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;
drop trigger if exists blog_posts_guard on blog_posts;
create trigger blog_posts_guard before insert or update on blog_posts for each row execute function blog_posts_guard();

create or replace function blog_posts_revision() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into blog_post_revisions (post_id, row_version, status, title, summary, body_md, cover_image_url, tags, deleted_at,
    changed_by, changed_by_email, created_at)
  values (new.id, new.row_version, new.status, new.title, new.summary, new.body_md, new.cover_image_url, new.tags,
    new.deleted_at, auth.uid(), jwt_email(), now());
  return null;
end;
$$;
drop trigger if exists blog_posts_revision on blog_posts;
create trigger blog_posts_revision after insert or update on blog_posts for each row execute function blog_posts_revision();

-- Revisions are append-only.
create or replace function blog_revisions_append_only() returns trigger
language plpgsql set search_path = public as $$
begin
  raise exception 'Blog revisions cannot be changed or removed' using errcode = '42501';
end;
$$;
drop trigger if exists blog_revisions_append_only on blog_post_revisions;
create trigger blog_revisions_append_only before update or delete on blog_post_revisions for each row execute function blog_revisions_append_only();

------------------------------------------------------------------------------
-- 4. Row-level security
------------------------------------------------------------------------------

alter table blog_authors enable row level security;
alter table blog_posts enable row level security;
alter table blog_post_revisions enable row level security;

drop policy if exists "authors read" on blog_authors;
create policy "authors read" on blog_authors for select using (blog_role() is not null);
drop policy if exists "editors add authors" on blog_authors;
create policy "editors add authors" on blog_authors for insert with check (blog_role() = 'editor');
drop policy if exists "editors change authors" on blog_authors;
create policy "editors change authors" on blog_authors for update using (blog_role() = 'editor') with check (blog_role() = 'editor');
drop policy if exists "authors change own profile" on blog_authors;
create policy "authors change own profile" on blog_authors for update using (id = blog_author_id()) with check (id = blog_author_id());

drop policy if exists "public reads published" on blog_posts;
create policy "public reads published" on blog_posts for select using (status = 'published' and deleted_at is null);
drop policy if exists "authors read posts" on blog_posts;
-- Editors can still read deleted rows (Postgres needs the row readable after the soft-delete update); the API hides them.
create policy "authors read posts" on blog_posts for select using (blog_role() = 'editor' or (blog_role() is not null and deleted_at is null));
drop policy if exists "authors create posts" on blog_posts;
create policy "authors create posts" on blog_posts for insert with check (blog_role() is not null);
drop policy if exists "authors change posts" on blog_posts;
create policy "authors change posts" on blog_posts for update
  using (blog_role() = 'editor' or (blog_role() = 'writer' and author_id = blog_author_id()))
  with check (blog_role() is not null);

drop policy if exists "authors read revisions" on blog_post_revisions;
create policy "authors read revisions" on blog_post_revisions for select using (blog_role() is not null);

-- Bylines for readers without exposing author e-mails: only the public fields of authors of published posts.
create or replace function blog_bylines() returns table (id uuid, display_name text, title text, bio text)
language sql stable security definer set search_path = public as $$
  select a.id, a.display_name, a.title, a.bio from blog_authors a
  where exists (select 1 from blog_posts p where p.author_id = a.id and p.status = 'published' and p.deleted_at is null)
$$;
grant execute on function blog_bylines() to anon, authenticated;

------------------------------------------------------------------------------
-- 5. Images: public bucket, read by anyone; blog authors upload (through the API, as themselves). Files are never
--    overwritten or removed by users (no update or delete policy).
------------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('blog-images', 'blog-images', true, 5242880, array['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
on conflict (id) do nothing;

drop policy if exists "blog authors upload images" on storage.objects;
create policy "blog authors upload images" on storage.objects for insert to authenticated
  with check (bucket_id = 'blog-images' and blog_role() is not null);

------------------------------------------------------------------------------
-- 6. Seed: active platform admins are editors with a byline
------------------------------------------------------------------------------

insert into blog_authors (email, display_name, role)
select lower(trim(email)), coalesce(nullif(trim(full_name), ''), split_part(email, '@', 1)), 'editor'
from admin_users where is_active
on conflict (email) do nothing;
