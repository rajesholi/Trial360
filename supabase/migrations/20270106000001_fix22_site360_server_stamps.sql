-- Fix 22 (rule 10, server timestamps only): Site360 safety (AE) reports and site tasks.
-- The browser used to send ae_reports.report_date / reported_by and site_tasks.completed_at / created_by.
-- These triggers set them from the database clock and the signed-in user, and ignore any value the client sends.
-- Additive only: two functions and four triggers. No data is changed.

create or replace function public.site360_ae_reports_stamp()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.report_date := current_date;
    new.reported_by := coalesce(auth.uid(), new.reported_by);  -- service-role jobs keep the value they set
    new.created_at  := now();
    new.updated_at  := now();
    new.resolved_date := case when new.status in ('Resolved', 'Closed') then current_date else null end;
  else
    new.report_date := old.report_date;
    new.reported_by := old.reported_by;
    new.created_at  := old.created_at;
    new.updated_at  := now();
    new.resolved_date := case
      when new.status in ('Resolved', 'Closed') and old.status is distinct from new.status then current_date
      when new.status in ('Resolved', 'Closed') then old.resolved_date
      else null end;
  end if;
  return new;
end;
$$;

create or replace function public.site360_site_tasks_stamp()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.created_by   := coalesce(auth.uid(), new.created_by);
    new.created_at   := now();
    new.completed_at := case when new.status = 'Completed' then now() else null end;
  else
    new.created_by   := old.created_by;
    new.created_at   := old.created_at;
    new.completed_at := case
      when new.status = 'Completed' and old.status is distinct from 'Completed' then now()
      when new.status = 'Completed' then old.completed_at
      else null end;
  end if;
  return new;
end;
$$;

drop trigger if exists ae_reports_server_stamp on public.ae_reports;
create trigger ae_reports_server_stamp
  before insert or update on public.ae_reports
  for each row execute function public.site360_ae_reports_stamp();

drop trigger if exists site_tasks_server_stamp on public.site_tasks;
create trigger site_tasks_server_stamp
  before insert or update on public.site_tasks
  for each row execute function public.site360_site_tasks_stamp();
