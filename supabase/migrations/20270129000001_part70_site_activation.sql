-- Part 70 (docs/part70-plan.md, D244 to D247): the Site Activation checklist is written only through security-definer
-- functions that check the site and role, stamp the person and server time and write the Site360 audit trail.
-- Before this, the browser inserted and updated site_activation_items directly and could delete rows (policies were ALL
-- and authenticated had every table privilege).

alter table public.site_activation_items
  add column if not exists position integer,
  add column if not exists row_version integer not null default 1,
  add column if not exists created_by uuid,
  add column if not exists created_by_email text,
  add column if not exists updated_at timestamptz,
  add column if not exists updated_by uuid,
  add column if not exists updated_by_email text,
  add column if not exists completed_by_email text,
  add column if not exists na_reason text;
alter table public.site_activation_items alter column status set default 'Open';
update public.site_activation_items set status = 'Open' where status is null or status not in ('Open', 'Closed', 'N/A');
update public.site_activation_items a set position = x.rn
  from (select id, row_number() over (partition by site_id, study_id order by created_at, id) as rn from public.site_activation_items) x
 where a.id = x.id and a.position is null;
alter table public.site_activation_items drop constraint if exists site_activation_items_status_check;
alter table public.site_activation_items add constraint site_activation_items_status_check check (status in ('Open', 'Closed', 'N/A'));
create index if not exists site_activation_items_study_site on public.site_activation_items (study_id, site_id, position);

alter table public.site_activation_items enable row level security;
drop policy if exists "org isolation" on public.site_activation_items;
drop policy if exists "site360 study access" on public.site_activation_items;
drop policy if exists "site360 activation read" on public.site_activation_items;
create policy "site360 activation read" on public.site_activation_items for select using (org_id = current_org_id());
revoke insert, update, delete, truncate on public.site_activation_items from public, anon, authenticated;

-- Internal: the item, locked, checked against the caller's site for its study (write role).
create or replace function public.site360_act_row(p_item uuid) returns public.site_activation_items
language plpgsql security definer set search_path = public as $$
declare a site_activation_items; w record;
begin
  select * into a from site_activation_items where id = p_item for update;
  if a.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into w from site360_staff_site(a.study_id, true);
  if w.site_id is distinct from a.site_id then raise exception 'not_found' using errcode = 'P0002'; end if;
  return a;
end $$;
revoke execute on function public.site360_act_row(uuid) from public, anon, authenticated;

create or replace function public.site360_act_summary(a public.site_activation_items) returns text
language sql stable set search_path = public as $$
  select concat_ws(' · ', a.item_name, case a.status when 'Closed' then 'Done' else a.status end,
    'Initials ' || nullif(a.reviewer_initials, ''), 'Comment: ' || nullif(a.notes, ''))
$$;
revoke execute on function public.site360_act_summary(public.site_activation_items) from public, anon, authenticated;

-- Add one item at the end of the study's checklist.
create or replace function public.site360_act_add(p_study uuid, p_name text) returns public.site_activation_items
language plpgsql security definer set search_path = public as $$
declare w record; a site_activation_items; v_name text := trim(coalesce(p_name, ''));
  v_email text := coalesce(auth.jwt() ->> 'email', 'system');
begin
  if length(v_name) < 3 then raise exception 'activation_item_required' using errcode = 'P0001'; end if;
  if length(v_name) > 1000 then raise exception 'too_long' using errcode = 'P0001'; end if;
  select * into w from site360_staff_site(p_study, true);
  perform pg_advisory_xact_lock(hashtext('site360_act:' || w.site_id::text || ':' || p_study::text));
  insert into site_activation_items (org_id, site_id, study_id, item_name, status, position, created_at, created_by, created_by_email,
    updated_at, updated_by, updated_by_email)
  values (w.org_id, w.site_id, p_study, v_name, 'Open',
    coalesce((select max(position) from site_activation_items where site_id = w.site_id and study_id = p_study), 0) + 1,
    now(), auth.uid(), v_email, now(), auth.uid(), v_email)
  returning * into a;
  perform site360_log(a.org_id, a.site_id, a.study_id, 'activation_item', a.id, 'Activation item added', null, site360_act_summary(a), null);
  return a;
end $$;

-- Add the standard regulatory checklist to an empty list (D246). Returns how many items were added.
create or replace function public.site360_act_add_standard(p_study uuid) returns integer
language plpgsql security definer set search_path = public as $$
declare w record; a site_activation_items; n integer := 0; v_name text;
  v_email text := coalesce(auth.jwt() ->> 'email', 'system');
begin
  select * into w from site360_staff_site(p_study, true);
  perform pg_advisory_xact_lock(hashtext('site360_act:' || w.site_id::text || ':' || p_study::text));
  if exists (select 1 from site_activation_items where site_id = w.site_id and study_id = p_study) then
    raise exception 'checklist_exists' using errcode = 'P0001';
  end if;
  foreach v_name in array array[
    'Investigator''s Agreement completed, signed and dated by the Principal Investigator.',
    'IRB/IEC Approval Letter',
    'Current medical license in the state of which the PI and any sub-investigator (if applicable) is conducting the trial.',
    'IRB/IEC Approved Informed Consent',
    'Signed Informed Consent Approval Checklist',
    'Current IRB/IEC membership list, statement of compliance or FWA number',
    'Curriculum vitae (CV) of PI and Sub-Investigators',
    'Protocol Signature Page: Signed and dated by PI.',
    'Financial Disclosure Forms: Financial disclosure forms must be completed, signed and dated by principal investigator and all sub-investigators listed.',
    'Check all investigators against the FDA Debarment List or Disqualified/Restricted/Assurances List',
    'Fully executed Clinical Trial Research Agreement (CTRA)'] loop
    n := n + 1;
    insert into site_activation_items (org_id, site_id, study_id, item_name, status, position, created_at, created_by, created_by_email,
      updated_at, updated_by, updated_by_email)
    values (w.org_id, w.site_id, p_study, v_name, 'Open', n, now(), auth.uid(), v_email, now(), auth.uid(), v_email)
    returning * into a;
    perform site360_log(a.org_id, a.site_id, a.study_id, 'activation_item', a.id, 'Activation item added', null, site360_act_summary(a), 'Standard checklist');
  end loop;
  return n;
end $$;

-- Change the description, reviewer initials or comment. A done item, or a new description, needs a reason (D245).
create or replace function public.site360_act_edit(p_item uuid, p_name text, p_initials text, p_notes text, p_row_version integer, p_reason text)
returns public.site_activation_items
language plpgsql security definer set search_path = public as $$
declare a site_activation_items; old_a site_activation_items;
  v_name text := trim(coalesce(p_name, ''));
  v_init text := nullif(trim(coalesce(p_initials, '')), '');
  v_notes text := nullif(trim(coalesce(p_notes, '')), '');
  v_email text := coalesce(auth.jwt() ->> 'email', 'system');
begin
  old_a := site360_act_row(p_item);
  if p_row_version is null or old_a.row_version <> p_row_version then raise exception 'stale_record' using errcode = 'P0001'; end if;
  if old_a.status = 'N/A' then raise exception 'item_not_applicable' using errcode = 'P0001'; end if;
  if length(v_name) < 3 then raise exception 'activation_item_required' using errcode = 'P0001'; end if;
  if length(v_name) > 1000 or length(coalesce(v_notes, '')) > 2000 then raise exception 'too_long' using errcode = 'P0001'; end if;
  if v_init is not null and v_init !~ '^[A-Za-z][A-Za-z. -]{0,9}$' then raise exception 'bad_initials' using errcode = 'P0001'; end if;
  if old_a.status = 'Closed' and v_init is null then raise exception 'initials_required' using errcode = 'P0001'; end if;
  if (old_a.status = 'Closed' or old_a.item_name is distinct from v_name) and length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  update site_activation_items set item_name = v_name, reviewer_initials = coalesce(v_init, ''), notes = v_notes,
    row_version = row_version + 1, updated_at = now(), updated_by = auth.uid(), updated_by_email = v_email
   where id = old_a.id returning * into a;
  perform site360_log(a.org_id, a.site_id, a.study_id, 'activation_item', a.id, 'Activation item edited',
    site360_act_summary(old_a), site360_act_summary(a), nullif(trim(coalesce(p_reason, '')), ''));
  return a;
end $$;

-- Done (initials, optional comment), reopen (reason), not applicable (reason) or restore (reason).
create or replace function public.site360_act_set_status(p_item uuid, p_status text, p_initials text, p_text text, p_row_version integer)
returns public.site_activation_items
language plpgsql security definer set search_path = public as $$
declare a site_activation_items; old_a site_activation_items;
  v_init text := nullif(trim(coalesce(p_initials, '')), '');
  v_text text := nullif(trim(coalesce(p_text, '')), '');
  v_email text := coalesce(auth.jwt() ->> 'email', 'system');
  v_action text;
begin
  old_a := site360_act_row(p_item);
  if p_row_version is null or old_a.row_version <> p_row_version then raise exception 'stale_record' using errcode = 'P0001'; end if;
  if not ((p_status = 'Closed' and old_a.status = 'Open') or (p_status = 'Open' and old_a.status in ('Closed', 'N/A'))
       or (p_status = 'N/A' and old_a.status in ('Open', 'Closed'))) then
    raise exception 'bad_status' using errcode = 'P0001';
  end if;
  if length(coalesce(v_text, '')) > 2000 then raise exception 'too_long' using errcode = 'P0001'; end if;
  if p_status = 'Closed' then
    if v_init is null then raise exception 'initials_required' using errcode = 'P0001'; end if;
    if v_init !~ '^[A-Za-z][A-Za-z. -]{0,9}$' then raise exception 'bad_initials' using errcode = 'P0001'; end if;
  elsif v_text is null or length(v_text) < 3 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;

  update site_activation_items set status = p_status, row_version = row_version + 1,
    updated_at = now(), updated_by = auth.uid(), updated_by_email = v_email,
    reviewer_initials = case when p_status = 'Closed' then v_init else '' end,
    notes = case when p_status = 'Closed' and v_text is not null then v_text else notes end,
    completed_at = case when p_status = 'Closed' then now() end,
    completed_by = case when p_status = 'Closed' then auth.uid() end,
    completed_by_email = case when p_status = 'Closed' then v_email end,
    na_reason = case when p_status = 'N/A' then v_text end
   where id = old_a.id returning * into a;
  v_action := case
    when p_status = 'Closed' then 'Activation item done'
    when p_status = 'N/A' then 'Activation item marked not applicable'
    when old_a.status = 'N/A' then 'Activation item restored'
    else 'Activation item reopened' end;
  perform site360_log(a.org_id, a.site_id, a.study_id, 'activation_item', a.id, v_action,
    site360_act_summary(old_a), site360_act_summary(a), case when p_status <> 'Closed' then v_text end);
  return a;
end $$;

revoke execute on function public.site360_act_add(uuid, text) from public, anon;
revoke execute on function public.site360_act_add_standard(uuid) from public, anon;
revoke execute on function public.site360_act_edit(uuid, text, text, text, integer, text) from public, anon;
revoke execute on function public.site360_act_set_status(uuid, text, text, text, integer) from public, anon;
grant execute on function public.site360_act_add(uuid, text) to authenticated;
grant execute on function public.site360_act_add_standard(uuid) to authenticated;
grant execute on function public.site360_act_edit(uuid, text, text, text, integer, text) to authenticated;
grant execute on function public.site360_act_set_status(uuid, text, text, text, integer) to authenticated;
