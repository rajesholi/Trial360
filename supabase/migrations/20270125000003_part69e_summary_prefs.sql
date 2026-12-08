-- Part 69e (docs/part69-plan.md): the Summary page's per-user setting "Show this summary when I open Site360".
-- D228 One row per user, off by default. A user reads only their own row and changes it only through the functions
--      below (no direct writes). It is a personal display setting, not trial data, so it is not in the audit trail;
--      updated_at is the server time.
-- D229 "Once a day" is decided by the server: site360_summary_check records the day it was shown and answers whether
--      to show it, in one statement, so two tabs or a shared computer can't show it twice for the same user. The day
--      is the browser's local date (sites have no time-zone setting yet), accepted only within one day of the server
--      date, as the visits API does.
-- Rollback: drop the two functions and the table (no other object uses them).

create table if not exists public.site360_user_prefs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  summary_on_login boolean not null default false,
  summary_last_shown_on date,
  updated_at timestamptz not null default now()
);
alter table public.site360_user_prefs enable row level security;
drop policy if exists "site360 prefs own row" on public.site360_user_prefs;
create policy "site360 prefs own row" on public.site360_user_prefs for select to authenticated using (user_id = auth.uid());
revoke insert, update, delete, truncate on public.site360_user_prefs from public, anon, authenticated;

-- Turn the pop-up on or off for the signed-in user.
create or replace function public.site360_set_summary_pref(p_on boolean)
returns public.site360_user_prefs
language plpgsql security definer set search_path = public as $$
declare r site360_user_prefs;
begin
  if auth.uid() is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_on is null then raise exception 'bad_pref'; end if;
  insert into site360_user_prefs (user_id, summary_on_login, updated_at) values (auth.uid(), p_on, now())
  on conflict (user_id) do update set summary_on_login = excluded.summary_on_login, updated_at = now()
  returning * into r;
  return r;
end $$;

-- Called once when Site360 opens: true (and the day recorded) only if the user turned the pop-up on and it has not
-- been shown on p_today yet.
create or replace function public.site360_summary_check(p_today date)
returns boolean
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if auth.uid() is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_today is null or p_today < current_date - 1 or p_today > current_date + 1 then raise exception 'bad_day'; end if;
  update site360_user_prefs set summary_last_shown_on = p_today, updated_at = now()
   where user_id = auth.uid() and summary_on_login
     and (summary_last_shown_on is null or summary_last_shown_on < p_today);
  get diagnostics n = row_count;
  return n = 1;
end $$;

revoke execute on function public.site360_set_summary_pref(boolean) from public, anon;
grant execute on function public.site360_set_summary_pref(boolean) to authenticated;
revoke execute on function public.site360_summary_check(date) from public, anon;
grant execute on function public.site360_summary_check(date) to authenticated;
