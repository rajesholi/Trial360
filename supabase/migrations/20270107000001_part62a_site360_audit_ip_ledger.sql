-- Part 62a (docs/part62-plan.md): Site360 audit trail and drug accountability.
-- D210 site360_audit_trail: append-only; written only by the Site360 database functions below; nobody can change it.
-- D211 ip_transactions: every receipt, dispensing, return, return to sponsor, destruction and correction. The balance on
--      ip_inventory is set only here, from the ledger, and can never go below zero. Event dates are clinical dates the
--      user enters; who and when it was recorded come from the server.
-- D212 Site users can no longer delete rows in ip_inventory, monitoring_visits, monitoring_action_items, ae_reports.
-- Checked 2026-11-27: all these tables are empty on DEV and PROD.
-- Reading follows the other Site360 tables: anyone in the site organisation (study-team access is a later decision).

-- ---------------------------------------------------------------------------------------------------------------
-- Audit trail
create table if not exists public.site360_audit_trail (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  site_id uuid,
  study_id uuid,
  entity text not null,
  entity_id uuid,
  action text not null,
  old_value text,
  new_value text,
  reason text,
  actor_id uuid,
  actor_email text,
  created_at timestamptz not null default now()
);
create index if not exists site360_audit_trail_study on public.site360_audit_trail (study_id, created_at desc);
create index if not exists site360_audit_trail_entity on public.site360_audit_trail (entity_id);
alter table public.site360_audit_trail enable row level security;
drop policy if exists "site360 audit read" on public.site360_audit_trail;
create policy "site360 audit read" on public.site360_audit_trail for select
  using (org_id = current_org_id());
revoke insert, update, delete, truncate on public.site360_audit_trail from public, anon, authenticated;

create or replace function public.site360_audit_guard() returns trigger
language plpgsql as $$
begin
  raise exception 'The Site360 audit trail cannot be changed or deleted';
end;
$$;
drop trigger if exists site360_audit_trail_guard on public.site360_audit_trail;
create trigger site360_audit_trail_guard before update or delete on public.site360_audit_trail
  for each row execute function public.site360_audit_guard();

-- Internal: used by the Site360 functions only (no grant to app users).
create or replace function public.site360_log(p_org uuid, p_site uuid, p_study uuid, p_entity text, p_entity_id uuid,
  p_action text, p_old text, p_new text, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into site360_audit_trail (org_id, site_id, study_id, entity, entity_id, action, old_value, new_value, reason, actor_id, actor_email, created_at)
  values (p_org, p_site, p_study, p_entity, p_entity_id, p_action, p_old, p_new, nullif(trim(coalesce(p_reason, '')), ''),
          auth.uid(), coalesce(auth.jwt() ->> 'email', 'system'), now());
end;
$$;
revoke execute on function public.site360_log(uuid, uuid, uuid, text, uuid, text, text, text, text) from public, anon, authenticated;

-- The caller's site for a study they may work on. p_write: also require a role that may record (Auditors read only).
create or replace function public.site360_staff_site(p_study uuid, p_write boolean,
  out site_id uuid, out org_id uuid) returns record
language plpgsql security definer stable set search_path = public as $$
declare
  v_role text;
begin
  select ur.org_id, ur.role into org_id, v_role from user_roles ur
   where ur.user_id = auth.uid() and coalesce(ur.is_active, true) limit 1;
  if org_id is null or not is_site_org(org_id::text) then raise exception 'not_found' using errcode = 'P0002'; end if;
  select s.id into site_id from sites s join site_studies ss on ss.site_id = s.id
   where s.org_id = site360_staff_site.org_id and ss.study_id = p_study limit 1;
  if site_id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  if p_write and v_role not in ('Site Coordinator', 'Investigator', 'Regulatory', 'System Administrator') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
end;
$$;
revoke execute on function public.site360_staff_site(uuid, boolean) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- Inventory items and the ledger
alter table public.ip_inventory
  add column if not exists unit text not null default 'units',
  add column if not exists created_by uuid,
  add column if not exists retired_at timestamptz,
  add column if not exists retired_by uuid,
  add column if not exists retired_reason text;
alter table public.ip_inventory drop constraint if exists ip_inventory_balance_not_negative;
alter table public.ip_inventory add constraint ip_inventory_balance_not_negative check (quantity_on_site >= 0);

create table if not exists public.ip_transactions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  site_id uuid not null,
  study_id uuid not null,
  item_id uuid not null references public.ip_inventory(id),
  txn_type text not null check (txn_type in ('Received', 'Dispensed', 'Returned', 'Returned to sponsor', 'Destroyed', 'Correction')),
  quantity numeric not null check (quantity <> 0),
  balance_after numeric not null check (balance_after >= 0),
  event_date date not null,
  participant_id uuid references public.participants(id),
  notes text,
  reason text,
  recorded_by uuid,
  recorded_by_email text,
  recorded_at timestamptz not null default now()
);
create index if not exists ip_transactions_item on public.ip_transactions (item_id, recorded_at);
create index if not exists ip_transactions_study on public.ip_transactions (study_id, recorded_at desc);
alter table public.ip_transactions enable row level security;
drop policy if exists "ip transactions read" on public.ip_transactions;
create policy "ip transactions read" on public.ip_transactions for select
  using (org_id = current_org_id());
revoke insert, update, delete, truncate on public.ip_transactions from public, anon, authenticated;
drop trigger if exists ip_transactions_guard on public.ip_transactions;
create trigger ip_transactions_guard before update or delete on public.ip_transactions
  for each row execute function public.site360_audit_guard();

-- Items are read by the page; every change goes through the functions below.
drop policy if exists "org isolation" on public.ip_inventory;
drop policy if exists "site360 study access" on public.ip_inventory;
drop policy if exists "ip inventory read" on public.ip_inventory;
create policy "ip inventory read" on public.ip_inventory for select
  using (org_id = current_org_id());
revoke insert, update, delete, truncate on public.ip_inventory from public, anon, authenticated;

-- D212: no deleting monitoring or safety rows (visits are cancelled, items and events closed).
revoke delete, truncate on public.monitoring_visits, public.monitoring_action_items, public.ae_reports from public, anon, authenticated;

-- Add an item (a product and lot) to a study at the caller's site. Its balance starts at 0: stock arrives as Received.
create or replace function public.site360_ip_add_item(p_study uuid, p_item_name text, p_lot text, p_expiry date,
  p_storage text, p_unit text) returns public.ip_inventory
language plpgsql security definer set search_path = public as $$
declare
  w record;
  v_row ip_inventory;
begin
  select * into w from site360_staff_site(p_study, true);
  if length(trim(coalesce(p_item_name, ''))) < 2 then raise exception 'item_name_required' using errcode = 'P0001'; end if;
  insert into ip_inventory (org_id, site_id, study_id, item_name, lot_number, expiry_date, storage_condition, unit,
                            quantity_on_site, quantity_pending, status, created_by, created_at, updated_at)
  values (w.org_id, w.site_id, p_study, trim(p_item_name), nullif(trim(coalesce(p_lot, '')), ''), p_expiry,
          nullif(trim(coalesce(p_storage, '')), ''), coalesce(nullif(trim(coalesce(p_unit, '')), ''), 'units'),
          0, 0, 'Active', auth.uid(), now(), now())
  returning * into v_row;
  perform site360_log(w.org_id, w.site_id, p_study, 'ip_item', v_row.id, 'Supply item added', null,
    format('%s%s%s', v_row.item_name, coalesce(', lot ' || v_row.lot_number, ''), coalesce(', expires ' || v_row.expiry_date::text, '')), null);
  return v_row;
end;
$$;

-- Record one movement. Received and Returned add; Dispensed, Returned to sponsor and Destroyed take away; a Correction
-- may be either and needs a reason. Dispensed and Returned name the participant.
create or replace function public.site360_ip_record(p_item uuid, p_type text, p_quantity numeric, p_event_date date,
  p_participant uuid, p_notes text, p_reason text) returns public.ip_transactions
language plpgsql security definer set search_path = public as $$
declare
  it ip_inventory;
  w record;
  v_delta numeric;
  v_balance numeric;
  v_txn ip_transactions;
  v_code text;
begin
  select * into it from ip_inventory where id = p_item for update;
  if it.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into w from site360_staff_site(it.study_id, true);
  if w.site_id <> it.site_id then raise exception 'not_found' using errcode = 'P0002'; end if;
  if it.retired_at is not null then raise exception 'item_retired' using errcode = 'P0001'; end if;
  if p_event_date is null or p_event_date > current_date or p_event_date < date '2000-01-01' then
    raise exception 'bad_event_date' using errcode = 'P0001';
  end if;
  if p_quantity is null or p_quantity = 0 then raise exception 'bad_quantity' using errcode = 'P0001'; end if;

  v_delta := case p_type
    when 'Received' then abs(p_quantity)
    when 'Returned' then abs(p_quantity)
    when 'Dispensed' then -abs(p_quantity)
    when 'Returned to sponsor' then -abs(p_quantity)
    when 'Destroyed' then -abs(p_quantity)
    when 'Correction' then p_quantity
  end;
  if v_delta is null then raise exception 'bad_type' using errcode = 'P0001'; end if;
  if p_type <> 'Correction' and p_quantity < 0 then raise exception 'bad_quantity' using errcode = 'P0001'; end if;
  if p_type = 'Correction' and length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required' using errcode = 'P0001'; end if;

  if p_type in ('Dispensed', 'Returned') then
    if p_participant is null then raise exception 'participant_required' using errcode = 'P0001'; end if;
    select participant_code into v_code from participants
     where id = p_participant and study_id = it.study_id and site_id = it.site_id;
    if v_code is null then raise exception 'participant_not_in_study' using errcode = 'P0001'; end if;
  elsif p_participant is not null then
    raise exception 'participant_not_allowed' using errcode = 'P0001';
  end if;
  if p_type = 'Dispensed' and it.expiry_date is not null and it.expiry_date < p_event_date then
    raise exception 'item_expired' using errcode = 'P0001';
  end if;

  v_balance := it.quantity_on_site + v_delta;
  if v_balance < 0 then raise exception 'balance_negative' using errcode = 'P0001', detail = it.quantity_on_site::text; end if;

  insert into ip_transactions (org_id, site_id, study_id, item_id, txn_type, quantity, balance_after, event_date,
    participant_id, notes, reason, recorded_by, recorded_by_email, recorded_at)
  values (it.org_id, it.site_id, it.study_id, it.id, p_type, v_delta, v_balance, p_event_date, p_participant,
    nullif(trim(coalesce(p_notes, '')), ''), nullif(trim(coalesce(p_reason, '')), ''), auth.uid(),
    coalesce(auth.jwt() ->> 'email', 'system'), now())
  returning * into v_txn;
  update ip_inventory set quantity_on_site = v_balance, updated_at = now() where id = it.id;

  perform site360_log(it.org_id, it.site_id, it.study_id, 'ip_item', it.id, 'Supply ' || lower(p_type),
    it.quantity_on_site::text,
    format('%s %s %s on %s%s, balance %s', case when v_delta > 0 then '+' else '' end, v_delta, it.unit, p_event_date,
           coalesce(', participant ' || v_code, ''), v_balance),
    coalesce(nullif(trim(coalesce(p_reason, '')), ''), nullif(trim(coalesce(p_notes, '')), '')));
  return v_txn;
end;
$$;

-- Retire an item (no longer used at the site). It stays listed with its ledger; nothing more can be recorded.
create or replace function public.site360_ip_retire(p_item uuid, p_reason text) returns public.ip_inventory
language plpgsql security definer set search_path = public as $$
declare
  it ip_inventory;
  w record;
begin
  select * into it from ip_inventory where id = p_item for update;
  if it.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into w from site360_staff_site(it.study_id, true);
  if w.site_id <> it.site_id then raise exception 'not_found' using errcode = 'P0002'; end if;
  if it.retired_at is not null then raise exception 'item_retired' using errcode = 'P0001'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required' using errcode = 'P0001'; end if;
  update ip_inventory set retired_at = now(), retired_by = auth.uid(), retired_reason = trim(p_reason), status = 'Retired', updated_at = now()
   where id = it.id returning * into it;
  perform site360_log(it.org_id, it.site_id, it.study_id, 'ip_item', it.id, 'Supply item retired', 'Active',
    format('Retired, balance %s %s', it.quantity_on_site, it.unit), p_reason);
  return it;
end;
$$;

revoke execute on function public.site360_ip_add_item(uuid, text, text, date, text, text) from public, anon;
revoke execute on function public.site360_ip_record(uuid, text, numeric, date, uuid, text, text) from public, anon;
revoke execute on function public.site360_ip_retire(uuid, text) from public, anon;
grant execute on function public.site360_ip_add_item(uuid, text, text, date, text, text) to authenticated;
grant execute on function public.site360_ip_record(uuid, text, numeric, date, uuid, text, text) to authenticated;
grant execute on function public.site360_ip_retire(uuid, text) to authenticated;
