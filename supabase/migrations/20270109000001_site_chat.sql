-- Homepage chat (Trinity on the public site, /index.html): conversations and their messages, for the admin portal.
--
-- * Written by the server only (POST /api/site-assistant, service role), never by a browser.
-- * Read by platform admins only (same rule as sales_inquiries / demo_requests: is_platform_admin_mfa()).
-- * Platform content, not client data: no org_id, no audit_trail (like sales_inquiries and the blog).
-- * No IP addresses: visitor_id is a one-way hash of the network address, only to group one visitor's chats.
-- * Server timestamps only (Rule 10). Messages are append-only; nothing is hard deleted (Rule 9): conversations
--   carry the soft-delete columns for removal requests.

create table if not exists site_chat_conversations (
  id uuid primary key default gen_random_uuid(),
  visitor_id uuid not null,
  page text not null default '/' check (length(page) <= 200),
  message_count int not null default 0,
  created_at timestamptz not null default now(),
  last_message_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by text,
  deleted_by_id uuid,
  deletion_reason text,
  pre_deletion_status text
);
create index if not exists site_chat_conversations_recent on site_chat_conversations (last_message_at desc);
create index if not exists site_chat_conversations_visitor on site_chat_conversations (visitor_id, created_at desc);

create table if not exists site_chat_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references site_chat_conversations(id),
  role text not null check (role in ('user', 'assistant')),
  content text not null check (length(content) between 1 and 8000),
  model text check (model is null or length(model) <= 100),
  created_at timestamptz not null default now()
);
create index if not exists site_chat_messages_conversation on site_chat_messages (conversation_id, created_at);

alter table site_chat_conversations enable row level security;
alter table site_chat_messages enable row level security;
revoke all on site_chat_conversations from anon;
revoke all on site_chat_messages from anon;
revoke insert, update, delete, truncate on site_chat_conversations from authenticated;
revoke insert, update, delete, truncate on site_chat_messages from authenticated;

drop policy if exists "platform admins read site chats" on site_chat_conversations;
create policy "platform admins read site chats" on site_chat_conversations for select to authenticated
  using (is_platform_admin_mfa());
drop policy if exists "platform admins read site chat messages" on site_chat_messages;
create policy "platform admins read site chat messages" on site_chat_messages for select to authenticated
  using (is_platform_admin_mfa());

-- Server time on every message, whatever the writer sends; then the conversation's count and last time follow.
create or replace function site_chat_message_stamp()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.created_at := now();
  update site_chat_conversations
     set message_count = message_count + 1, last_message_at = now()
   where id = new.conversation_id;
  return new;
end;
$$;
revoke all on function site_chat_message_stamp() from public, anon, authenticated;

drop trigger if exists stamp_insert on site_chat_messages;
create trigger stamp_insert before insert on site_chat_messages
  for each row execute function site_chat_message_stamp();

-- Messages are append-only.
create or replace function site_chat_messages_append_only()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  raise exception 'site_chat_messages is append-only';
end;
$$;
drop trigger if exists append_only on site_chat_messages;
create trigger append_only before update or delete on site_chat_messages
  for each row execute function site_chat_messages_append_only();

-- Conversations: created_at never changes; times are the server's on insert.
create or replace function site_chat_conversation_stamp()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.last_message_at := now();
    new.message_count := 0;
  else
    new.created_at := old.created_at;
  end if;
  return new;
end;
$$;
drop trigger if exists stamp_row on site_chat_conversations;
create trigger stamp_row before insert or update on site_chat_conversations
  for each row execute function site_chat_conversation_stamp();

-- No hard deletes of conversations either (soft delete columns instead).
create or replace function site_chat_conversations_no_delete()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  raise exception 'site_chat_conversations rows are soft deleted only';
end;
$$;
drop trigger if exists no_delete on site_chat_conversations;
create trigger no_delete before delete on site_chat_conversations
  for each row execute function site_chat_conversations_no_delete();
