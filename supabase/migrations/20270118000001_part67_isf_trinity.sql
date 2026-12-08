-- Part 67 step 67a: Ask Trinity on the ISF (Site360). Plan: docs/part67-plan.md.
-- Read-only, cited questions and answers over one study's ISF. Site360-own tables only (Rule 2); TMF360 Trinity
-- tables are not used, except trinity_usage, the platform's internal AI cost log (kind 'isf_chat').
--
-- * isf_ai_settings.ask_trinity: one switch per site, OFF until the PI or ISF owner turns it on
--   (isf_set_ask_trinity, reason required, written to isf_audit_trail). The existing filing switch is unchanged.
-- * isf_ai_readable(document): may the AI read this record at all? Only records filed on the ISF Index, never under
--   ISF_03.02 (participant consent) or ISF_13.04 (unblinding), whatever the restriction setting, and never under a
--   section that is currently restricted. These hold patient-identifying or unblinding information (plan D3).
-- * isf_text_pages: the text of each page of a filed file version. Derived data (re-made from the file at any time),
--   never a record. Written by the server only; readable only by people who can see the record, and only when the
--   AI may read it. A re-index upserts; reads keep only pages of the record's current file (file_hash).
-- * isf_text_status: one row per file version: indexed / empty / failed / excluded. Lets the backfill find what
--   is left, and shows why a record has no text.
-- * isf_search_pages(): ranked page matches over Approved, not archived records of one ISF (word forms match;
--   falls back to "any of the words" when no page holds them all, as in Part 66). Runs as the caller (RLS applies).
-- * isf_trinity_chats / isf_trinity_messages / isf_trinity_feedback: each user's own conversations. Written by the
--   server only; messages are append-only (never changed or removed); the model name is not readable by users.
-- * trinity_usage.kind gains 'isf_chat' (cost counts against the organisation's one monthly AI allowance).
-- Server timestamps only (Rule 10). Nothing is hard deleted (Rule 9).
begin;

------------------------------------------------------------------------------
-- Switch
------------------------------------------------------------------------------
alter table isf_ai_settings add column if not exists ask_trinity boolean not null default false;

create or replace function isf_set_ask_trinity(p_site_id uuid, p_enabled boolean, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
  v_old boolean;
  v_reason text := isf_text(p_reason, 3, 'Reason');
begin
  select org_id into v_org from sites where id = p_site_id;
  if v_org is null then raise exception 'Site not found' using errcode = 'P0002'; end if;
  if not isf_config_admin(v_org) then raise exception 'Only the PI or the ISF owner can change AI settings' using errcode = '42501'; end if;
  select ask_trinity into v_old from isf_ai_settings where site_id = p_site_id;
  insert into isf_ai_settings (site_id, org_id, ask_trinity, updated_at, updated_by, updated_by_email)
  values (p_site_id, v_org, p_enabled, now(), auth.uid(), jwt_email())
  on conflict (site_id) do update set ask_trinity = excluded.ask_trinity, updated_at = now(), updated_by = auth.uid(), updated_by_email = jwt_email();
  insert into isf_audit_trail (org_id, site_id, action, previous_value, new_value, signature_reason)
  values (v_org, p_site_id, 'ISF Ask Trinity ' || case when p_enabled then 'switched on' else 'switched off' end,
    coalesce(v_old, false)::text, p_enabled::text, v_reason);
end;
$$;

------------------------------------------------------------------------------
-- What the AI may read
------------------------------------------------------------------------------
create or replace function isf_ai_readable(p_document_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select i.section_code not in ('ISF_03.02', 'ISF_13.04')
       and not exists (select 1 from isf_restricted_sections r where r.index_id = i.index_id and r.section_code = i.section_code and r.is_active)
    from isf_documents d
    join isf_index_items i on i.id = d.index_item_id
    where d.id = p_document_id
  ), false)
$$;

------------------------------------------------------------------------------
-- Page text (derived data)
------------------------------------------------------------------------------
create table if not exists isf_text_pages (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references isf_document_versions(id),
  document_id uuid not null references isf_documents(id),
  org_id uuid not null references organizations(id),
  site_id uuid not null references sites(id),
  study_id uuid not null references studies(id),
  file_hash text not null,
  page_no integer not null check (page_no >= 1),
  -- false: a file without fixed pages (Word, text); the whole text is stored as page 1 and no page is cited.
  paged boolean not null default true,
  content text not null default '',
  tsv tsvector generated always as (to_tsvector('english', left(content, 200000))) stored,
  created_at timestamptz not null default now(),
  extracted_at timestamptz not null default now(),
  unique (version_id, page_no)
);
create index if not exists isf_text_pages_tsv on isf_text_pages using gin (tsv);
create index if not exists isf_text_pages_document on isf_text_pages (document_id, file_hash);
create index if not exists isf_text_pages_site_study on isf_text_pages (site_id, study_id);

alter table isf_text_pages enable row level security;
revoke insert, update, delete, truncate on isf_text_pages from anon, authenticated;
revoke all on isf_text_pages from anon;
drop policy if exists "readable with the record when the AI may read it" on isf_text_pages;
create policy "readable with the record when the AI may read it" on isf_text_pages for select to authenticated
  using (isf_can_access_study(org_id, study_id) and isf_doc_id_visible(document_id) and isf_ai_readable(document_id));

create table if not exists isf_text_status (
  version_id uuid primary key references isf_document_versions(id),
  document_id uuid not null references isf_documents(id),
  org_id uuid not null references organizations(id),
  site_id uuid not null references sites(id),
  study_id uuid not null references studies(id),
  file_hash text not null,
  status text not null check (status in ('indexed', 'empty', 'failed', 'excluded')),
  pages integer not null default 0 check (pages >= 0),
  error text check (error is null or length(error) <= 500),
  created_at timestamptz not null default now(),
  indexed_at timestamptz not null default now()
);
create index if not exists isf_text_status_site_study on isf_text_status (site_id, study_id);
alter table isf_text_status enable row level security;
revoke insert, update, delete, truncate on isf_text_status from anon, authenticated;
revoke all on isf_text_status from anon;
drop policy if exists "readable with the record" on isf_text_status;
create policy "readable with the record" on isf_text_status for select to authenticated
  using (isf_can_access_study(org_id, study_id) and isf_doc_id_visible(document_id));

-- Server clock on every write of derived text.
create or replace function isf_text_stamp() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then new.created_at := now(); else new.created_at := old.created_at; end if;
  if tg_table_name = 'isf_text_pages' then new.extracted_at := now(); else new.indexed_at := now(); end if;
  return new;
end;
$$;
drop trigger if exists isf_text_pages_stamp on isf_text_pages;
create trigger isf_text_pages_stamp before insert or update on isf_text_pages for each row execute function isf_text_stamp();
drop trigger if exists isf_text_status_stamp on isf_text_status;
create trigger isf_text_status_stamp before insert or update on isf_text_status for each row execute function isf_text_stamp();

------------------------------------------------------------------------------
-- Page search (runs as the caller)
------------------------------------------------------------------------------
create or replace function isf_search_pages(p_site uuid, p_study uuid, p_query text, p_limit integer default 20)
returns table (document_id uuid, page_no integer, paged boolean, rank real, snippet text)
language sql stable security invoker set search_path = public as $$
  with q as (
         select websearch_to_tsquery('english', p_query) as q_all,
                nullif(replace(websearch_to_tsquery('english', p_query)::text, ' & ', ' | '), '')::tsquery as q_any
       ),
       docs as (
         select d.id, d.file_hash from isf_documents d
         where d.site_id = p_site and d.study_id = p_study and d.status = 'Approved' and d.archived_at is null
           and isf_ai_readable(d.id)
       ),
       pages as (
         select p.id, p.document_id, p.page_no, p.paged, p.tsv from isf_text_pages p
         join docs on docs.id = p.document_id and docs.file_hash = p.file_hash
       ),
       hits as (
         select 1 as pass, pages.id, ts_rank(pages.tsv, q.q_all) as rank
         from pages cross join q where pages.tsv @@ q.q_all
       ),
       any_hits as (
         select 2 as pass, pages.id, ts_rank(pages.tsv, q.q_any) as rank
         from pages cross join q
         where not exists (select 1 from hits) and q.q_any is not null and pages.tsv @@ q.q_any
       ),
       top as (
         select * from (select * from hits union all select * from any_hits) h
         order by rank desc
         limit least(greatest(coalesce(p_limit, 20), 1), 50)
       )
  select p.document_id, p.page_no, p.paged, top.rank,
         ts_headline('english', left(p.content, 200000), case when top.pass = 1 then q.q_all else q.q_any end,
                     'StartSel=[[, StopSel=]], MaxWords=30, MinWords=12, MaxFragments=2, FragmentDelimiter= … ')
  from top cross join q
  join isf_text_pages p on p.id = top.id
  order by top.rank desc
$$;

------------------------------------------------------------------------------
-- Conversations (each user's own; written by the server only)
------------------------------------------------------------------------------
create table if not exists isf_trinity_chats (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  site_id uuid not null references sites(id),
  study_id uuid not null references studies(id),
  user_id uuid not null,
  title text not null default 'New conversation' check (length(title) between 1 and 120),
  message_count integer not null default 0,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  last_message_at timestamptz,
  deleted_at timestamptz,
  deleted_by text,
  deleted_by_id uuid,
  deletion_reason text,
  pre_deletion_status text
);
create index if not exists isf_trinity_chats_user on isf_trinity_chats (user_id, site_id, study_id, updated_at desc);

create table if not exists isf_trinity_messages (
  id uuid primary key default gen_random_uuid(),
  chat_id uuid not null references isf_trinity_chats(id),
  org_id uuid not null references organizations(id),
  seq integer not null check (seq >= 1),
  role text not null check (role in ('user', 'ai')),
  text text not null check (length(text) between 1 and 20000),
  model text check (model is null or length(model) <= 100),
  prompt_version text check (prompt_version is null or length(prompt_version) <= 60),
  sources jsonb not null default '[]',
  lookups jsonb not null default '[]',
  guard text check (guard is null or guard in ('tripwire', 'declined')),
  created_at timestamptz not null default now(),
  unique (chat_id, seq)
);

create table if not exists isf_trinity_feedback (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references isf_trinity_messages(id),
  org_id uuid not null references organizations(id),
  user_id uuid not null,
  rating text not null check (rating in ('up', 'down')),
  comment text check (comment is null or length(comment) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (message_id, user_id)
);

alter table isf_trinity_chats enable row level security;
alter table isf_trinity_messages enable row level security;
alter table isf_trinity_feedback enable row level security;
revoke all on isf_trinity_chats, isf_trinity_messages, isf_trinity_feedback from anon;
revoke insert, update, delete, truncate on isf_trinity_chats, isf_trinity_messages, isf_trinity_feedback from authenticated;
-- The model name stays with the Trial360 team (owner rule 2026-12-05): users may read every column but model.
revoke select on isf_trinity_messages from authenticated;
grant select (id, chat_id, org_id, seq, role, text, prompt_version, sources, guard, created_at) on isf_trinity_messages to authenticated;

drop policy if exists "own isf trinity chats" on isf_trinity_chats;
create policy "own isf trinity chats" on isf_trinity_chats for select to authenticated
  using (user_id = auth.uid() and deleted_at is null and isf_can_access_study(org_id, study_id));
drop policy if exists "messages of own isf trinity chats" on isf_trinity_messages;
create policy "messages of own isf trinity chats" on isf_trinity_messages for select to authenticated
  using (exists (select 1 from isf_trinity_chats c where c.id = chat_id));
drop policy if exists "own isf trinity feedback" on isf_trinity_feedback;
create policy "own isf trinity feedback" on isf_trinity_feedback for select to authenticated
  using (user_id = auth.uid());

create or replace function isf_trinity_chats_stamp() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' then raise exception 'Conversations are never deleted; remove them with a reason' using errcode = '42501'; end if;
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.message_count := 0;
    new.last_message_at := null;
  else
    if (new.org_id, new.site_id, new.study_id, new.user_id, new.created_at) is distinct from (old.org_id, old.site_id, old.study_id, old.user_id, old.created_at) then
      raise exception 'A conversation can''t be moved to another user, site or study' using errcode = '42501';
    end if;
    if new.deleted_at is not null and old.deleted_at is null then new.deleted_at := now(); end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists isf_trinity_chats_stamp on isf_trinity_chats;
create trigger isf_trinity_chats_stamp before insert or update or delete on isf_trinity_chats for each row execute function isf_trinity_chats_stamp();

-- Messages: append-only, next number in order, server time; the chat's counters follow.
create or replace function isf_trinity_messages_guard() returns trigger
language plpgsql set search_path = public as $$
declare
  c isf_trinity_chats;
begin
  if tg_op <> 'INSERT' then
    raise exception 'Trinity messages can only be added, never changed or removed' using errcode = '42501';
  end if;
  select * into c from isf_trinity_chats where id = new.chat_id for update;
  if c.id is null or c.deleted_at is not null then raise exception 'Conversation not found' using errcode = 'P0002'; end if;
  if new.org_id <> c.org_id then raise exception 'Organisation does not match the conversation' using errcode = '42501'; end if;
  if new.seq <> c.message_count + 1 then raise exception 'Messages must be added in order' using errcode = '23514'; end if;
  new.created_at := now();
  update isf_trinity_chats set message_count = new.seq, last_message_at = now() where id = c.id;
  return new;
end;
$$;
drop trigger if exists isf_trinity_messages_guard on isf_trinity_messages;
create trigger isf_trinity_messages_guard before insert or update or delete on isf_trinity_messages for each row execute function isf_trinity_messages_guard();

create or replace function isf_trinity_feedback_stamp() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' then raise exception 'Feedback is never deleted' using errcode = '42501'; end if;
  if tg_op = 'INSERT' then new.created_at := now();
  else
    if (new.message_id, new.user_id, new.org_id, new.created_at) is distinct from (old.message_id, old.user_id, old.org_id, old.created_at) then
      raise exception 'Feedback can only change its rating and comment' using errcode = '42501';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists isf_trinity_feedback_stamp on isf_trinity_feedback;
create trigger isf_trinity_feedback_stamp before insert or update or delete on isf_trinity_feedback for each row execute function isf_trinity_feedback_stamp();

------------------------------------------------------------------------------
-- Cost log: the ISF chat joins the organisation's one AI allowance
------------------------------------------------------------------------------
alter table trinity_usage drop constraint if exists trinity_usage_kind_check;
alter table trinity_usage add constraint trinity_usage_kind_check check (kind in ('chat', 'inspection', 'agent', 'isf_chat'));

------------------------------------------------------------------------------
-- Grants
------------------------------------------------------------------------------
revoke all on function isf_set_ask_trinity(uuid, boolean, text), isf_ai_readable(uuid), isf_search_pages(uuid, uuid, text, integer) from public, anon;
grant execute on function isf_set_ask_trinity(uuid, boolean, text), isf_ai_readable(uuid), isf_search_pages(uuid, uuid, text, integer) to authenticated;

commit;
