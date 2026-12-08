-- Part 63b (manual feature, no AI): request missing documents from a site contact (docs/part63-plan.md).
-- A request names one recipient from the organisation directory and one or more open expected records
-- (placeholders) of a study. TMF360 emails the list; the site replies with the files to the study's intake address,
-- where people file them through Document Intake as usual. When an expected record is fulfilled, its request item is
-- fulfilled by the database; when all items are, the request is. Later, Trinity drafts requests (proposal_id).
-- TMF360 only. Server times and actors; audit by structure_audit; no deletes.

begin;

create table if not exists public.document_requests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  study_id uuid not null references public.studies(id),
  study_country_id uuid references public.study_countries(id),
  study_site_id uuid references public.study_sites(id),
  recipient_person_id uuid references public.persons(id),
  recipient_email text not null check (recipient_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(recipient_email) <= 320),
  recipient_name text check (length(recipient_name) <= 200),
  message text check (length(message) <= 4000),
  status text not null default 'open' check (status in ('open', 'fulfilled', 'cancelled')),
  email_status text not null default 'not_sent' check (email_status in ('not_sent', 'sent', 'failed')),
  proposal_id uuid,
  sent_by uuid,
  sent_by_email text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  fulfilled_at timestamptz,
  cancelled_at timestamptz,
  cancelled_by uuid,
  change_reason text,
  row_version integer not null default 1
);
create index if not exists document_requests_study on public.document_requests (study_id, status, created_at desc);

create table if not exists public.document_request_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  request_id uuid not null references public.document_requests(id),
  placeholder_id uuid not null references public.placeholders(id),
  status text not null default 'open' check (status in ('open', 'fulfilled', 'cancelled')),
  fulfilled_document_id uuid references public.documents(id),
  fulfilled_at timestamptz,
  created_at timestamptz not null default now(),
  unique (request_id, placeholder_id)
);
create index if not exists document_request_items_placeholder on public.document_request_items (placeholder_id, status);

-- Guards: server times and actors; only open -> fulfilled | cancelled; a cancel needs a reason; fixed fields stay fixed.
create or replace function public.document_requests_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.updated_at := now();
    new.status := 'open';
    new.fulfilled_at := null; new.cancelled_at := null; new.cancelled_by := null;
    if auth.uid() is not null then
      new.sent_by := auth.uid();
      new.sent_by_email := coalesce(auth.jwt() ->> 'email', new.sent_by_email);
    end if;
    return new;
  end if;
  if (new.org_id, new.study_id, new.study_country_id, new.study_site_id, new.recipient_person_id, new.recipient_email,
      new.recipient_name, new.message, new.proposal_id, new.sent_by, new.sent_by_email, new.created_at)
     is distinct from
     (old.org_id, old.study_id, old.study_country_id, old.study_site_id, old.recipient_person_id, old.recipient_email,
      old.recipient_name, old.message, old.proposal_id, old.sent_by, old.sent_by_email, old.created_at) then
    raise exception 'A sent document request cannot be changed' using errcode = 'check_violation';
  end if;
  if new.status is distinct from old.status then
    if old.status <> 'open' or new.status not in ('fulfilled', 'cancelled') then
      raise exception 'A document request can only go from open to fulfilled or cancelled' using errcode = 'check_violation';
    end if;
    if new.status = 'cancelled' then
      if length(trim(coalesce(new.change_reason, ''))) < 3 then
        raise exception 'Cancelling a document request needs a reason' using errcode = 'check_violation';
      end if;
      new.cancelled_at := now();
      new.cancelled_by := auth.uid();
    else
      new.fulfilled_at := now();
    end if;
  else
    new.cancelled_at := old.cancelled_at; new.cancelled_by := old.cancelled_by; new.fulfilled_at := old.fulfilled_at;
  end if;
  new.updated_at := now();
  new.row_version := old.row_version + 1;
  return new;
end;
$$;
drop trigger if exists document_requests_guard on public.document_requests;
create trigger document_requests_guard before insert or update on public.document_requests
  for each row execute function public.document_requests_guard();

create or replace function public.document_request_items_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.status := 'open'; new.fulfilled_document_id := null; new.fulfilled_at := null;
    return new;
  end if;
  if (new.org_id, new.request_id, new.placeholder_id, new.created_at) is distinct from (old.org_id, old.request_id, old.placeholder_id, old.created_at) then
    raise exception 'A document request item cannot be changed' using errcode = 'check_violation';
  end if;
  if new.status is distinct from old.status then
    if old.status <> 'open' then
      raise exception 'A closed document request item cannot be reopened' using errcode = 'check_violation';
    end if;
    if new.status = 'fulfilled' then new.fulfilled_at := now(); end if;
  end if;
  return new;
end;
$$;
drop trigger if exists document_request_items_guard on public.document_request_items;
create trigger document_request_items_guard before insert or update on public.document_request_items
  for each row execute function public.document_request_items_guard();

-- An item belongs to a request of the same organisation and its placeholder to the same study.
create or replace function public.document_request_items_check() returns trigger
language plpgsql set search_path = public as $$
declare r record; p record;
begin
  select org_id, study_id into r from document_requests where id = new.request_id;
  select org_id, study_id, status into p from placeholders where id = new.placeholder_id;
  if r is null or p is null or r.org_id <> new.org_id or p.org_id <> new.org_id or p.study_id <> r.study_id then
    raise exception 'The expected record does not belong to this request''s study' using errcode = 'check_violation';
  end if;
  if p.status <> 'open' then
    raise exception 'Only open expected records can be requested' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
drop trigger if exists document_request_items_check on public.document_request_items;
create trigger document_request_items_check before insert on public.document_request_items
  for each row execute function public.document_request_items_check();

-- Fulfilment: when an expected record is fulfilled, its open items are, and then each request whose items all are.
create or replace function public.document_requests_on_placeholder() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_req uuid;
begin
  if new.status = 'fulfilled' and old.status is distinct from 'fulfilled' then
    for v_req in
      update document_request_items set status = 'fulfilled', fulfilled_document_id = new.document_id
       where placeholder_id = new.id and status = 'open' returning request_id
    loop
      update document_requests set status = 'fulfilled'
       where id = v_req and status = 'open'
         and not exists (select 1 from document_request_items i where i.request_id = v_req and i.status = 'open');
    end loop;
  end if;
  return new;
end;
$$;
drop trigger if exists zz_document_requests_fulfil on public.placeholders;
create trigger zz_document_requests_fulfil after update of status on public.placeholders
  for each row execute function public.document_requests_on_placeholder();

-- Audit.
drop trigger if exists document_requests_audit on public.document_requests;
create trigger document_requests_audit after insert or update on public.document_requests for each row execute function structure_audit();
drop trigger if exists document_request_items_audit on public.document_request_items;
create trigger document_request_items_audit after insert or update on public.document_request_items for each row execute function structure_audit();

-- Row-level security (mirrors placeholders).
alter table public.document_requests enable row level security;
alter table public.document_request_items enable row level security;
revoke all on public.document_requests, public.document_request_items from anon;
revoke delete, truncate on public.document_requests, public.document_request_items from authenticated;

drop policy if exists "study members read document requests" on public.document_requests;
create policy "study members read document requests" on public.document_requests for select to authenticated
  using (org_id in (select ur.org_id from user_roles ur where ur.user_id = auth.uid() and ur.is_active)
         and can_access_study_id(study_id) and site_scope_ok_id(study_id, study_country_id, study_site_id));
drop policy if exists "study editors send document requests" on public.document_requests;
create policy "study editors send document requests" on public.document_requests for insert to authenticated
  with check (has_org_permission(org_id, 'edit_study') and can_access_study_id(study_id));
drop policy if exists "study editors close document requests" on public.document_requests;
create policy "study editors close document requests" on public.document_requests for update to authenticated
  using (has_org_permission(org_id, 'edit_study') and can_access_study_id(study_id))
  with check (has_org_permission(org_id, 'edit_study') and can_access_study_id(study_id));

drop policy if exists "study members read document request items" on public.document_request_items;
create policy "study members read document request items" on public.document_request_items for select to authenticated
  using (exists (select 1 from document_requests r where r.id = document_request_items.request_id));
drop policy if exists "study editors add document request items" on public.document_request_items;
create policy "study editors add document request items" on public.document_request_items for insert to authenticated
  with check (exists (select 1 from document_requests r where r.id = document_request_items.request_id and r.org_id = document_request_items.org_id
                      and has_org_permission(r.org_id, 'edit_study') and can_access_study_id(r.study_id)));
-- Items change only through the fulfilment trigger (security definer) or a cancel by the server.
revoke update on public.document_request_items from authenticated;

commit;
