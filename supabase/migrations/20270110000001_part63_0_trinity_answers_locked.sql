-- Part 63 Phase 0, gap A1 (docs/trinity-ai/03-gap-list.md): Trinity's answers can't be changed by users.
-- Before: policy "own trinity chats" (FOR ALL) plus table-wide INSERT/UPDATE let a user rewrite an AI answer, its model
-- or its sources through the REST API. After:
--  * users may only set the working-note fields (title, pin, archive) and create a chat in a study they can access;
--  * messages are written by the server only (service role, lib/api/trinity.ts);
--  * the database refuses any change to messages that is not a pure append, whoever makes it.
-- No data change. Applies to TMF360 only.

begin;

-- 1. Column-level privileges (least privilege). RLS policy "own trinity chats" still decides which rows.
revoke insert, update on public.trinity_chats from authenticated;
grant insert (org_id, study_id, user_id, title, is_pinned, is_active) on public.trinity_chats to authenticated;
grant update (title, is_pinned, is_active) on public.trinity_chats to authenticated;

-- 2. Append-only messages: earlier entries never change, nothing is removed.
create or replace function trinity_chats_messages_append_only() returns trigger
language plpgsql set search_path = public as $$
declare
  old_len int := jsonb_array_length(coalesce(old.messages, '[]'::jsonb));
  new_len int := jsonb_array_length(coalesce(new.messages, '[]'::jsonb));
begin
  if new.messages is not distinct from old.messages then
    return new;
  end if;
  if new_len < old_len or exists (
    select 1 from generate_series(0, old_len - 1) i
    where (new.messages -> i) is distinct from (old.messages -> i)
  ) then
    raise exception 'Trinity chat messages can only be added, never changed or removed'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

drop trigger if exists trinity_chats_messages_append_only on public.trinity_chats;
create trigger trinity_chats_messages_append_only before update of messages on public.trinity_chats
  for each row execute function trinity_chats_messages_append_only();

commit;
