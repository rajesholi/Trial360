-- "Talk to sales" contact page (/contact.html): messages from the public form.
--
-- * Written by the server only (POST /api/v1/sales-inquiries: validated, rate-limited, honeypot), never by a browser.
-- * Read and updated by platform admins only (same rule as demo_requests: is_platform_admin_mfa()).
-- * A sales message, not a demo booking: kept apart from demo_requests and site360_demo_requests (Rule 3).
-- * Server timestamps only (Rule 10); soft delete only (Rule 9): no delete grant for anyone.

create table if not exists sales_inquiries (
  id uuid primary key default gen_random_uuid(),
  full_name text not null check (length(trim(full_name)) between 1 and 200),
  email text not null check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(email) <= 320),
  company text check (company is null or length(company) <= 300),
  subject text not null check (length(trim(subject)) between 1 and 200),
  message text not null check (length(trim(message)) between 1 and 5000),
  status text not null default 'New' check (status in ('New', 'Contacted', 'Closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  updated_by uuid,
  deleted_at timestamptz,
  deleted_by text,
  deleted_by_id uuid,
  deletion_reason text,
  pre_deletion_status text
);
create index if not exists sales_inquiries_recent on sales_inquiries (created_at desc);
create index if not exists sales_inquiries_email_recent on sales_inquiries (lower(email), created_at desc);

alter table sales_inquiries enable row level security;
revoke all on sales_inquiries from anon;
revoke insert, delete, truncate on sales_inquiries from authenticated;

drop policy if exists "platform admins read sales inquiries" on sales_inquiries;
create policy "platform admins read sales inquiries" on sales_inquiries for select to authenticated
  using (is_platform_admin_mfa());
drop policy if exists "platform admins update sales inquiries" on sales_inquiries;
create policy "platform admins update sales inquiries" on sales_inquiries for update to authenticated
  using (is_platform_admin_mfa()) with check (is_platform_admin_mfa());

-- Server time and the acting user on every update; created_at cannot be changed after insert.
create or replace function stamp_sales_inquiry_update()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.created_at := old.created_at;
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;

drop trigger if exists stamp_update on sales_inquiries;
create trigger stamp_update before update on sales_inquiries
  for each row execute function stamp_sales_inquiry_update();
