-- Part 64a (docs/part64-plan.md): Site360 delegation log.
-- * staff_delegations becomes a per-study log: who may do which study tasks, from when, until when, signed by the PI.
-- * Every change goes through the functions below (add, PI sign with a password re-check, end with a reason). Browsers
--   read only; nothing is deleted; a signed delegation never changes (to change one, end it and add a new one).
-- * Every change is in site360_audit_trail with the server time and the person.
-- Checked 2026-12-04: staff_delegations is empty on DEV and PROD and no page or API uses it, so the new not-null and
-- check constraints are safe. The old delegated_tasks jsonb column is left in place, unused.

begin;

alter table public.staff_delegations
  add column if not exists study_id uuid references public.studies(id),
  add column if not exists staff_email text,
  add column if not exists task_codes text[] not null default '{}',
  add column if not exists other_task text,
  add column if not exists created_by uuid,
  add column if not exists created_by_email text,
  add column if not exists signed_by uuid,
  add column if not exists signed_by_email text,
  add column if not exists signature_proof_id uuid references public.isf_reauth_proofs(id),
  add column if not exists signature_meaning text,
  add column if not exists ended_at timestamptz,
  add column if not exists ended_by uuid,
  add column if not exists ended_by_email text,
  add column if not exists end_reason text,
  add column if not exists updated_at timestamptz not null default now();

alter table public.staff_delegations
  alter column site_id set not null,
  alter column org_id set not null,
  alter column study_id set not null,
  alter column staff_user_id set not null,
  alter column effective_date set not null,
  alter column signed_by_pi set not null,
  alter column created_at set not null;

alter table public.staff_delegations drop constraint if exists staff_delegations_tasks_ok;
alter table public.staff_delegations add constraint staff_delegations_tasks_ok check (
  cardinality(task_codes) > 0 and task_codes <@ array['consent', 'eligibility', 'medical_history', 'physical_exam', 'vitals',
    'ecg', 'sample_collection', 'sample_processing', 'ip_dispensing', 'ip_accountability', 'ae_assessment', 'crf_entry',
    'questionnaires', 'scheduling', 'other']::text[]);
alter table public.staff_delegations drop constraint if exists staff_delegations_dates_ok;
alter table public.staff_delegations add constraint staff_delegations_dates_ok check (expiry_date is null or expiry_date >= effective_date);

create index if not exists staff_delegations_study on public.staff_delegations (study_id, staff_user_id);

-- Read: anyone in the site organisation (same rule as the other Site360 tables, Part 62a). Write: functions only.
alter table public.staff_delegations enable row level security;
drop policy if exists "org isolation" on public.staff_delegations;
drop policy if exists "delegations read" on public.staff_delegations;
create policy "delegations read" on public.staff_delegations for select using (org_id = current_org_id());
revoke all on public.staff_delegations from anon;
revoke insert, update, delete, truncate on public.staff_delegations from public, authenticated;

-- Never deleted; once signed or ended, what was delegated can't change. Only the signature and end fields are set,
-- once each, by the functions below.
create or replace function public.staff_delegations_guard() returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'Delegations are never deleted. End the delegation with a reason.'; end if;
  if (new.site_id, new.org_id, new.study_id, new.staff_user_id, new.role, new.task_codes, new.other_task,
      new.effective_date, new.expiry_date, new.created_by, new.created_at)
     is distinct from
     (old.site_id, old.org_id, old.study_id, old.staff_user_id, old.role, old.task_codes, old.other_task,
      old.effective_date, old.expiry_date, old.created_by, old.created_at) then
    raise exception 'A delegation cannot be changed. End it and add a new one.';
  end if;
  if old.signed_at is not null and (new.signed_at, new.signed_by, new.signature_proof_id, new.signed_by_pi, new.signature_meaning)
     is distinct from (old.signed_at, old.signed_by, old.signature_proof_id, old.signed_by_pi, old.signature_meaning) then
    raise exception 'A signed delegation cannot be signed again';
  end if;
  if old.ended_at is not null and (new.ended_at, new.ended_by, new.end_reason) is distinct from (old.ended_at, old.ended_by, old.end_reason) then
    raise exception 'This delegation has already ended';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists staff_delegations_guard on public.staff_delegations;
create trigger staff_delegations_guard before update or delete on public.staff_delegations
  for each row execute function public.staff_delegations_guard();

-- The study's PI: organisation role Investigator or PI (as for ISF signatures), or study team role PI.
create or replace function public.site360_is_study_pi(p_org uuid, p_study uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select isf_is_pi(p_org) or exists (
    select 1 from study_members sm
     where sm.user_id = auth.uid()::text and sm.study_id = p_study::text and sm.org_id = p_org::text
       and sm.role = 'PI' and coalesce(sm.is_active, true))
$$;
revoke execute on function public.site360_is_study_pi(uuid, uuid) from public, anon;
grant execute on function public.site360_is_study_pi(uuid, uuid) to authenticated;

-- Add a delegation (not yet signed). The person must be an active user of the site and on the study team.
create or replace function public.site360_delegation_add(p_study uuid, p_staff uuid, p_tasks text[], p_other text,
  p_role text, p_effective date, p_expiry date) returns public.staff_delegations
language plpgsql security definer set search_path = public as $$
declare
  w record;
  v_person record;
  v_row staff_delegations;
  v_tasks text[];
begin
  select * into w from site360_staff_site(p_study, true);
  select ur.full_name, ur.email into v_person from user_roles ur
   where ur.org_id = w.org_id and ur.user_id = p_staff and coalesce(ur.is_active, true);
  if not found then raise exception 'staff_not_at_site' using errcode = 'P0001'; end if;
  if not exists (select 1 from study_members sm where sm.study_id = p_study::text and sm.user_id = p_staff::text
                   and sm.org_id = w.org_id::text and coalesce(sm.is_active, true)) then
    raise exception 'staff_not_on_team' using errcode = 'P0001';
  end if;
  select array_agg(distinct t order by t) into v_tasks from unnest(coalesce(p_tasks, '{}')) t;
  if v_tasks is null or not (v_tasks <@ array['consent', 'eligibility', 'medical_history', 'physical_exam', 'vitals',
      'ecg', 'sample_collection', 'sample_processing', 'ip_dispensing', 'ip_accountability', 'ae_assessment', 'crf_entry',
      'questionnaires', 'scheduling', 'other']::text[]) then
    raise exception 'bad_tasks' using errcode = 'P0001';
  end if;
  if 'other' = any(v_tasks) and length(trim(coalesce(p_other, ''))) < 3 then
    raise exception 'other_task_required' using errcode = 'P0001';
  end if;
  if p_effective is null or p_effective < date '2000-01-01' or p_effective > current_date + 366
     or (p_expiry is not null and p_expiry < p_effective) then
    raise exception 'bad_dates' using errcode = 'P0001';
  end if;
  if exists (select 1 from staff_delegations d where d.study_id = p_study and d.staff_user_id = p_staff and d.ended_at is null) then
    raise exception 'delegation_exists' using errcode = 'P0001';
  end if;

  insert into staff_delegations (site_id, org_id, study_id, staff_user_id, staff_name, staff_email, role, task_codes,
    other_task, effective_date, expiry_date, signed_by_pi, created_by, created_by_email, created_at, updated_at)
  values (w.site_id, w.org_id, p_study, p_staff, coalesce(nullif(v_person.full_name, ''), v_person.email), v_person.email,
    nullif(trim(coalesce(p_role, '')), ''), v_tasks,
    case when 'other' = any(v_tasks) then trim(p_other) end, p_effective, p_expiry, false, auth.uid(),
    coalesce(auth.jwt() ->> 'email', 'system'), now(), now())
  returning * into v_row;

  perform site360_log(w.org_id, w.site_id, p_study, 'delegation', v_row.id, 'Delegation added', null,
    format('%s: %s%s, from %s%s', v_row.staff_name, array_to_string(v_tasks, ', '),
           coalesce(' (' || v_row.other_task || ')', ''), p_effective, coalesce(' until ' || p_expiry::text, '')), null);
  return v_row;
end;
$$;

-- The PI signs one or more delegations of one study. p_proof is the single-use password re-check the API wrote.
create or replace function public.site360_delegation_sign(p_study uuid, p_ids uuid[], p_proof uuid) returns integer
language plpgsql security definer set search_path = public as $$
declare
  w record;
  d staff_delegations;
  v_n integer := 0;
begin
  select * into w from site360_staff_site(p_study, false);
  if not site360_is_study_pi(w.org_id, p_study) then raise exception 'pi_only' using errcode = '42501'; end if;
  if coalesce(cardinality(p_ids), 0) = 0 then raise exception 'not_found' using errcode = 'P0002'; end if;

  update isf_reauth_proofs set used_at = now()
   where id = p_proof and user_id = auth.uid() and purpose = 'site_delegation_sign' and used_at is null
     and created_at > now() - interval '5 minutes';
  if not found then raise exception 'proof_expired' using errcode = '42501'; end if;

  for d in select * from staff_delegations where id = any(p_ids) order by created_at for update loop
    if d.study_id <> p_study or d.org_id <> w.org_id then raise exception 'not_found' using errcode = 'P0002'; end if;
    if d.ended_at is not null then raise exception 'delegation_ended' using errcode = 'P0001'; end if;
    if d.signed_at is not null then raise exception 'already_signed' using errcode = 'P0001'; end if;
    update staff_delegations set signed_by_pi = true, signed_at = now(), signed_by = auth.uid(),
      signed_by_email = coalesce(auth.jwt() ->> 'email', 'system'), signature_proof_id = p_proof,
      signature_meaning = 'I delegate the listed tasks to the listed people and confirm they are qualified and trained to do them.'
     where id = d.id;
    -- The meaning is the exact sentence the PI saw in the sign dialog (DELEGATION_SIGNATURE_MEANING in the app).
    perform site360_log(d.org_id, d.site_id, d.study_id, 'delegation', d.id, 'Delegation signed by PI', 'Awaiting PI signature',
      format('Signed for %s. Meaning: I delegate the listed tasks to the listed people and confirm they are qualified and trained to do them.', d.staff_name), null);
    v_n := v_n + 1;
  end loop;
  if v_n <> cardinality(p_ids) then raise exception 'not_found' using errcode = 'P0002'; end if;
  return v_n;
end;
$$;

-- End a delegation (signed or not) with a reason. The row stays with its history.
create or replace function public.site360_delegation_end(p_id uuid, p_reason text) returns public.staff_delegations
language plpgsql security definer set search_path = public as $$
declare
  d staff_delegations;
  w record;
begin
  select * into d from staff_delegations where id = p_id for update;
  if d.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into w from site360_staff_site(d.study_id, false);
  if w.org_id <> d.org_id then raise exception 'not_found' using errcode = 'P0002'; end if;
  if not site360_is_study_pi(d.org_id, d.study_id) then
    perform site360_staff_site(d.study_id, true);
  end if;
  if d.ended_at is not null then raise exception 'delegation_ended' using errcode = 'P0001'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required' using errcode = 'P0001'; end if;
  update staff_delegations set ended_at = now(), ended_by = auth.uid(), ended_by_email = coalesce(auth.jwt() ->> 'email', 'system'),
    end_reason = trim(p_reason)
   where id = d.id returning * into d;
  perform site360_log(d.org_id, d.site_id, d.study_id, 'delegation', d.id, 'Delegation ended',
    case when d.signed_at is null then 'Awaiting PI signature' else 'Signed' end, 'Ended', p_reason);
  return d;
end;
$$;

revoke execute on function public.site360_delegation_add(uuid, uuid, text[], text, text, date, date) from public, anon;
revoke execute on function public.site360_delegation_sign(uuid, uuid[], uuid) from public, anon;
revoke execute on function public.site360_delegation_end(uuid, text) from public, anon;
grant execute on function public.site360_delegation_add(uuid, uuid, text[], text, text, date, date) to authenticated;
grant execute on function public.site360_delegation_sign(uuid, uuid[], uuid) to authenticated;
grant execute on function public.site360_delegation_end(uuid, text) to authenticated;

commit;
