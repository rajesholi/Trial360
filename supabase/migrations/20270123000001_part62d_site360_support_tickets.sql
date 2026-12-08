-- Part 62d (docs/part62-plan.md): Site360 support tickets that work.
-- D213 A ticket is created only by site360_create_ticket(): the server sets the organisation, site, the person, the
--      time and the status (Open). The browser can no longer insert rows directly (Rule 10: no client timestamps).
--      Any active user of a Site organisation may raise one (Auditors too); at most 20 per site per day.
-- Site users keep reading their organisation's tickets (existing policy); replies and status stay with the platform
-- admins (existing admin routes and policies). No delete policy exists, so tickets cannot be deleted from the app.
-- Checked 2026-12-06: site360_support_tickets has 0 rows on DEV and PROD, so the checks below cannot fail on old data.

alter table public.site360_support_tickets
  drop constraint if exists site360_support_tickets_priority_check,
  add constraint site360_support_tickets_priority_check check (priority in ('Low', 'Medium', 'High')),
  drop constraint if exists site360_support_tickets_status_check,
  add constraint site360_support_tickets_status_check check (status in ('Open', 'In progress', 'Resolved')),
  drop constraint if exists site360_support_tickets_title_check,
  add constraint site360_support_tickets_title_check check (length(trim(coalesce(title, ''))) between 3 and 200),
  drop constraint if exists site360_support_tickets_description_check,
  add constraint site360_support_tickets_description_check check (length(coalesce(description, '')) <= 5000);

create index if not exists site360_support_tickets_org on public.site360_support_tickets (org_id, created_at desc);

drop policy if exists "org members can insert site360_support_tickets" on public.site360_support_tickets;

create or replace function public.site360_create_ticket(p_title text, p_description text, p_priority text)
returns public.site360_support_tickets
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
  v_site uuid;
  v_row site360_support_tickets;
begin
  select ur.org_id into v_org from user_roles ur
   where ur.user_id = auth.uid() and coalesce(ur.is_active, true) limit 1;
  if v_org is null or not is_site_org(v_org::text) then raise exception 'not_found' using errcode = 'P0002'; end if;
  if length(trim(coalesce(p_title, ''))) < 3 then raise exception 'ticket_title_required' using errcode = 'P0001'; end if;
  if length(trim(coalesce(p_description, ''))) < 10 then raise exception 'ticket_description_required' using errcode = 'P0001'; end if;
  if coalesce(p_priority, '') not in ('Low', 'Medium', 'High') then raise exception 'bad_priority' using errcode = 'P0001'; end if;
  if (select count(*) from site360_support_tickets t where t.org_id = v_org and t.created_at > now() - interval '1 day') >= 20 then
    raise exception 'ticket_limit' using errcode = 'P0001';
  end if;
  select s.id into v_site from sites s where s.org_id = v_org order by s.created_at nulls last, s.id limit 1;

  insert into site360_support_tickets (org_id, site_id, created_by_email, title, description, priority, status, created_at)
  values (v_org, v_site, coalesce(auth.jwt() ->> 'email', ''), trim(p_title), trim(p_description), p_priority, 'Open', now())
  returning * into v_row;
  return v_row;
end;
$$;
revoke execute on function public.site360_create_ticket(text, text, text) from public, anon;
grant execute on function public.site360_create_ticket(text, text, text) to authenticated;
