-- Part 43 Step B: support ticket replies become their own rows (server time, real author), instead of lines appended
-- to support_tickets.replies with the browser's clock. Clients write through POST /api/v1/support-tickets/:id/replies
-- (their own session, RLS below); platform support writes through /api/v1/admin/tickets/:id/replies (service role).
--
-- The old support_tickets.replies text is kept as it is and shown read-only as "Earlier replies". It is NOT split into
-- rows: each row needs a real author and a server time, which the old text cannot give (the stamp was the browser's).

create table if not exists support_ticket_replies (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references support_tickets(id),
  org_id uuid not null references organizations(id),
  author_id uuid not null,
  author_email text not null,
  is_staff boolean not null default false,
  body text not null check (char_length(btrim(body)) between 1 and 5000),
  created_at timestamptz not null default now()
);

create index if not exists support_ticket_replies_ticket_idx on support_ticket_replies (ticket_id, created_at);

-- The organisation always comes from the ticket, and the time is always the server's.
create or replace function support_ticket_reply_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  select org_id into new.org_id from support_tickets where id = new.ticket_id;
  if new.org_id is null then
    raise exception 'support_ticket_replies: ticket % not found', new.ticket_id;
  end if;
  new.created_at := now();
  return new;
end;
$$;

drop trigger if exists support_ticket_replies_stamp on support_ticket_replies;
create trigger support_ticket_replies_stamp before insert on support_ticket_replies
  for each row execute function support_ticket_reply_stamp();

drop trigger if exists support_ticket_replies_append_only on support_ticket_replies;
create trigger support_ticket_replies_append_only before update or delete on support_ticket_replies
  for each row execute function append_only();
drop trigger if exists support_ticket_replies_no_truncate on support_ticket_replies;
create trigger support_ticket_replies_no_truncate before truncate on support_ticket_replies
  for each statement execute function append_only();

alter table support_ticket_replies enable row level security;

-- Members read their organisation's replies; platform admins read all.
drop policy if exists "org members read ticket replies" on support_ticket_replies;
create policy "org members read ticket replies" on support_ticket_replies
  for select using (org_id = current_org_id() or is_platform_admin());

-- A member replies as themselves, never as staff (staff replies come from the server only).
drop policy if exists "org members add own ticket replies" on support_ticket_replies;
create policy "org members add own ticket replies" on support_ticket_replies
  for insert with check (org_id = current_org_id() and author_id = auth.uid() and is_staff = false);

comment on table support_ticket_replies is 'Part 43: one row per support ticket reply. Append-only; server timestamps; org from the ticket.';
comment on column support_tickets.replies is 'Deprecated (Part 43): replies before Nov 2026, read-only. New replies are rows in support_ticket_replies.';
