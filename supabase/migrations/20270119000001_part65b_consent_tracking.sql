-- Part 65b: consent tracking per participant, re-consent, withdrawal type (Site360). Plan: docs/part65-plan.md.
-- ICH E6(R3) Appendix C: signed consent forms are essential records and consent comes before any study procedure.
-- FDA 2008 guidance: data collected before a withdrawal stays.
--
-- * participant_consents: every consent a participant signed. The form is an Approved ISF record under Blank Forms
--   (ISF_03.03.01-*), same site and study; its title, version and effective date are copied so a later ISF change
--   never rewrites history. Soft delete only ("entered in error" with a reason).
-- * participant_reconsent_flags: the site ticks who must re-consent to a new form version (never automatic).
--   Resolved by the matching consent, or cancelled with a reason.
-- * participants.withdrawal_type / withdrawal_type_at: which kind of withdrawal.
-- * Functions (the only write path): site360_add_participant, site360_record_consent, site360_void_consent,
--   site360_flag_reconsent, site360_cancel_reconsent, site360_withdraw_participant, site360_consent_checks.
--   site360_set_participant_status no longer accepts Withdrawn (use the withdrawal function).
-- Server timestamps only. Nothing is deleted. Audit entries go to p360_audit_trail (hash chained) via p360_log.

begin;

------------------------------------------------------------------------------
-- Withdrawal type on participants
------------------------------------------------------------------------------
alter table participants add column if not exists withdrawal_type text;
alter table participants add column if not exists withdrawal_type_at timestamptz;
alter table participants drop constraint if exists participants_withdrawal_type_check;
alter table participants add constraint participants_withdrawal_type_check
  check (withdrawal_type is null or withdrawal_type in ('treatment_stopped', 'visits_stopped', 'consent_withdrawn'));

------------------------------------------------------------------------------
-- Consents
------------------------------------------------------------------------------
create table if not exists participant_consents (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  site_id uuid not null references sites(id),
  study_id uuid not null references studies(id),
  participant_id uuid not null references participants(id),
  isf_document_id uuid not null references isf_documents(id),
  form_version_no integer not null,
  form_title text not null,
  form_version text not null,
  form_effective_date date,
  signed_on date not null,
  consent_by text not null,
  language text not null default 'en',
  kind text not null check (kind in ('initial', 'reconsent')),
  reason text,
  notes text,
  created_at timestamptz not null default now(),
  created_by uuid,
  created_by_email text,
  deleted_at timestamptz,
  deleted_by text,
  deleted_by_id uuid,
  deletion_reason text,
  check (kind = 'initial' or length(trim(coalesce(reason, ''))) >= 3)
);
create index if not exists participant_consents_participant on participant_consents (participant_id, signed_on desc) where deleted_at is null;
create index if not exists participant_consents_study on participant_consents (study_id, site_id) where deleted_at is null;

create table if not exists participant_reconsent_flags (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  site_id uuid not null references sites(id),
  study_id uuid not null references studies(id),
  participant_id uuid not null references participants(id),
  isf_document_id uuid not null references isf_documents(id),
  form_version_no integer not null,
  form_title text not null,
  form_version text not null,
  reason text not null check (length(trim(reason)) >= 3),
  flagged_at timestamptz not null default now(),
  flagged_by uuid,
  flagged_by_email text,
  resolved_consent_id uuid references participant_consents(id),
  resolved_at timestamptz,
  cancelled_at timestamptz,
  cancelled_by uuid,
  cancelled_by_email text,
  cancel_reason text
);
create unique index if not exists participant_reconsent_flags_open
  on participant_reconsent_flags (participant_id, isf_document_id, form_version_no) where resolved_at is null and cancelled_at is null;
create index if not exists participant_reconsent_flags_study on participant_reconsent_flags (study_id, site_id);

alter table participant_consents enable row level security;
alter table participant_reconsent_flags enable row level security;
revoke all on participant_consents, participant_reconsent_flags from anon;
revoke insert, update, delete, truncate on participant_consents, participant_reconsent_flags from authenticated;
grant select on participant_consents, participant_reconsent_flags to authenticated;

drop policy if exists "site360 study access" on participant_consents;
create policy "site360 study access" on participant_consents for select to authenticated
  using (site360_can_access_study(org_id, study_id));
drop policy if exists "site360 study access" on participant_reconsent_flags;
create policy "site360 study access" on participant_reconsent_flags for select to authenticated
  using (site360_can_access_study(org_id, study_id));

-- Guard: no deletes; a consent changes only by soft delete, a flag only by resolve or cancel (each once).
create or replace function participant_consents_guard() returns trigger
language plpgsql set search_path = public as $$
declare
  v_allowed text[];
begin
  if tg_op = 'DELETE' then raise exception 'Consent records are never deleted (soft delete only)'; end if;
  if tg_table_name = 'participant_consents' then
    if old.deleted_at is not null then raise exception 'This consent record is already marked as entered in error'; end if;
    v_allowed := array['deleted_at', 'deleted_by', 'deleted_by_id', 'deletion_reason'];
  else
    if old.resolved_at is not null or old.cancelled_at is not null then raise exception 'This re-consent request is already closed'; end if;
    v_allowed := array['resolved_consent_id', 'resolved_at', 'cancelled_at', 'cancelled_by', 'cancelled_by_email', 'cancel_reason'];
  end if;
  if (to_jsonb(new) - v_allowed) is distinct from (to_jsonb(old) - v_allowed) then
    raise exception 'Only the closing fields of this record can change';
  end if;
  return new;
end;
$$;
drop trigger if exists participant_consents_guard on participant_consents;
create trigger participant_consents_guard before update or delete on participant_consents
  for each row execute function participant_consents_guard();
drop trigger if exists participant_reconsent_flags_guard on participant_reconsent_flags;
create trigger participant_reconsent_flags_guard before update or delete on participant_reconsent_flags
  for each row execute function participant_consents_guard();

------------------------------------------------------------------------------
-- The consent form: an Approved ISF Blank Forms record of the participant's site and study
------------------------------------------------------------------------------
create or replace function site360_consent_form(p_form uuid, p_site uuid, p_study uuid)
returns isf_documents
language plpgsql stable security definer set search_path = public as $$
declare
  d isf_documents;
begin
  select * into d from isf_documents
   where id = p_form and site_id = p_site and study_id = p_study
     and status = 'Approved' and archived_at is null
     and subartifact_code like 'ISF\_03.03.01-%';
  if d.id is null then raise exception 'form_not_approved' using errcode = 'P0001'; end if;
  return d;
end;
$$;
revoke execute on function site360_consent_form(uuid, uuid, uuid) from public, anon, authenticated;

-- Shared input checks for a signed consent.
create or replace function site360_check_consent_input(p_signed_on date, p_consent_by text, p_effective date)
returns void
language plpgsql stable as $$
begin
  -- One day of slack: the server date is UTC and a site east of UTC is already on the next day.
  if p_signed_on is null or p_signed_on > current_date + 1 or p_signed_on < date '2000-01-01' then
    raise exception 'signed_date_invalid' using errcode = 'P0001';
  end if;
  if p_effective is not null and p_signed_on < p_effective then
    raise exception 'signed_before_form' using errcode = 'P0001';
  end if;
  if length(trim(coalesce(p_consent_by, ''))) < 2 or length(p_consent_by) > 200 then
    raise exception 'consent_by_required' using errcode = 'P0001';
  end if;
end;
$$;
revoke execute on function site360_check_consent_input(date, text, date) from public, anon, authenticated;

------------------------------------------------------------------------------
-- Add a participant with the consent they signed (consent comes before screening)
------------------------------------------------------------------------------
create or replace function site360_add_participant(
  p_site uuid, p_study uuid, p_code text, p_name text, p_email text, p_phone text, p_language text,
  p_form uuid, p_signed_on date, p_consent_by text, p_consent_language text, p_notes text)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
  v_code text := trim(coalesce(p_code, ''));
  v_name text := trim(coalesce(p_name, ''));
  d isf_documents;
  v_pid uuid;
begin
  select org_id into v_org from sites where id = p_site;
  if auth.uid() is null or v_org is null or not site360_can_access_study(v_org, p_study) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if not exists (select 1 from site_studies ss where ss.site_id = p_site and ss.study_id = p_study) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if length(v_code) < 1 or length(v_code) > 40 or length(v_name) < 1 or length(v_name) > 200 then
    raise exception 'bad_participant' using errcode = 'P0001';
  end if;
  if exists (select 1 from participants x where x.study_id = p_study and x.site_id = p_site and lower(trim(x.participant_code)) = lower(v_code)) then
    raise exception 'code_in_use' using errcode = 'P0001';
  end if;
  d := site360_consent_form(p_form, p_site, p_study);
  perform site360_check_consent_input(p_signed_on, p_consent_by, d.effective_date);

  insert into participants (org_id, study_id, site_id, participant_code, full_name, email, phone, language_preference, status, created_by)
  values (v_org, p_study, p_site, v_code, v_name, nullif(trim(coalesce(p_email, '')), ''), nullif(trim(coalesce(p_phone, '')), ''),
          coalesce(nullif(p_language, ''), 'en'), 'screening', auth.uid())
  returning id into v_pid;

  insert into participant_consents (org_id, site_id, study_id, participant_id, isf_document_id, form_version_no, form_title,
    form_version, form_effective_date, signed_on, consent_by, language, kind, notes, created_by, created_by_email)
  values (v_org, p_site, p_study, v_pid, d.id, coalesce(d.version_no, 1), coalesce(nullif(d.title, ''), d.record_label, 'Consent form'),
    coalesce(nullif(trim(d.version), ''), 'v' || coalesce(d.version_no, 1)), d.effective_date, p_signed_on, trim(p_consent_by),
    coalesce(nullif(p_consent_language, ''), 'en'), 'initial', nullif(trim(coalesce(p_notes, '')), ''), auth.uid(), jwt_email());

  perform p360_log(v_pid, 'Participant added', 'staff', jsonb_build_object('to', 'screening', 'reason', 'Added with signed consent'), auth.uid(), jwt_email());
  perform p360_log(v_pid, 'Consent recorded', 'staff', jsonb_build_object(
    'form', coalesce(nullif(d.title, ''), d.record_label), 'version', coalesce(nullif(trim(d.version), ''), 'v' || coalesce(d.version_no, 1)),
    'signed_on', p_signed_on, 'by', trim(p_consent_by), 'kind', 'initial'), auth.uid(), jwt_email());
  return v_pid;
end;
$$;

------------------------------------------------------------------------------
-- Record a consent for an existing participant (first = initial, later = re-consent with a reason)
------------------------------------------------------------------------------
create or replace function site360_record_consent(
  p_participant uuid, p_form uuid, p_signed_on date, p_consent_by text, p_language text, p_reason text, p_notes text)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  p participants;
  d isf_documents;
  v_kind text;
  v_id uuid;
  v_version text;
begin
  if auth.uid() is null or not p360_staff_can(p_participant) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  select * into p from participants where id = p_participant for update;
  d := site360_consent_form(p_form, p.site_id, p.study_id);
  perform site360_check_consent_input(p_signed_on, p_consent_by, d.effective_date);
  v_kind := case when exists (select 1 from participant_consents c where c.participant_id = p.id and c.deleted_at is null)
                 then 'reconsent' else 'initial' end;
  if v_kind = 'reconsent' and length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  v_version := coalesce(nullif(trim(d.version), ''), 'v' || coalesce(d.version_no, 1));

  insert into participant_consents (org_id, site_id, study_id, participant_id, isf_document_id, form_version_no, form_title,
    form_version, form_effective_date, signed_on, consent_by, language, kind, reason, notes, created_by, created_by_email)
  values (p.org_id, p.site_id, p.study_id, p.id, d.id, coalesce(d.version_no, 1), coalesce(nullif(d.title, ''), d.record_label, 'Consent form'),
    v_version, d.effective_date, p_signed_on, trim(p_consent_by), coalesce(nullif(p_language, ''), 'en'), v_kind,
    nullif(left(trim(coalesce(p_reason, '')), 1000), ''), nullif(left(trim(coalesce(p_notes, '')), 2000), ''), auth.uid(), jwt_email())
  returning id into v_id;

  update participant_reconsent_flags f set resolved_consent_id = v_id, resolved_at = now()
   where f.participant_id = p.id and f.isf_document_id = d.id and f.form_version_no <= coalesce(d.version_no, 1)
     and f.resolved_at is null and f.cancelled_at is null;

  perform p360_log(p.id, 'Consent recorded', 'staff', jsonb_build_object(
    'form', coalesce(nullif(d.title, ''), d.record_label), 'version', v_version, 'signed_on', p_signed_on,
    'by', trim(p_consent_by), 'kind', v_kind, 'reason', nullif(trim(coalesce(p_reason, '')), '')), auth.uid(), jwt_email());
  return v_id;
end;
$$;

create or replace function site360_void_consent(p_consent uuid, p_reason text)
returns void
language plpgsql security definer set search_path = public as $$
declare
  c participant_consents;
begin
  select * into c from participant_consents where id = p_consent;
  if c.id is null or auth.uid() is null or not p360_staff_can(c.participant_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if c.deleted_at is not null then raise exception 'not_found' using errcode = 'P0002'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required' using errcode = 'P0001'; end if;
  update participant_consents set deleted_at = now(), deleted_by = jwt_email(), deleted_by_id = auth.uid(),
         deletion_reason = left(trim(p_reason), 1000)
   where id = c.id;
  perform p360_log(c.participant_id, 'Consent marked as entered in error', 'staff', jsonb_build_object(
    'form', c.form_title, 'version', c.form_version, 'signed_on', c.signed_on, 'reason', trim(p_reason)), auth.uid(), jwt_email());
end;
$$;

------------------------------------------------------------------------------
-- Re-consent: the site ticks who must re-consent to a new form version
------------------------------------------------------------------------------
create or replace function site360_flag_reconsent(p_site uuid, p_study uuid, p_form uuid, p_participants uuid[], p_reason text)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
  d isf_documents;
  v_pid uuid;
  p participants;
  v_count integer := 0;
  v_version text;
begin
  select org_id into v_org from sites where id = p_site;
  if auth.uid() is null or v_org is null or not site360_can_access_study(v_org, p_study) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required' using errcode = 'P0001'; end if;
  if coalesce(array_length(p_participants, 1), 0) = 0 or array_length(p_participants, 1) > 500 then
    raise exception 'bad_participant' using errcode = 'P0001';
  end if;
  d := site360_consent_form(p_form, p_site, p_study);
  v_version := coalesce(nullif(trim(d.version), ''), 'v' || coalesce(d.version_no, 1));

  foreach v_pid in array p_participants loop
    select * into p from participants where id = v_pid;
    if p.id is null or p.site_id <> p_site or p.study_id <> p_study then
      raise exception 'not_found' using errcode = 'P0002';
    end if;
    if p360_participant_ended(p.status) then
      raise exception 'participant_ended' using errcode = 'P0001', detail = p.participant_code;
    end if;
    -- Already signed this version (or later): nothing to ask.
    continue when exists (select 1 from participant_consents c where c.participant_id = p.id and c.deleted_at is null
                           and c.isf_document_id = d.id and c.form_version_no >= coalesce(d.version_no, 1));
    insert into participant_reconsent_flags (org_id, site_id, study_id, participant_id, isf_document_id, form_version_no,
      form_title, form_version, reason, flagged_by, flagged_by_email)
    values (p.org_id, p.site_id, p.study_id, p.id, d.id, coalesce(d.version_no, 1), coalesce(nullif(d.title, ''), d.record_label, 'Consent form'),
      v_version, left(trim(p_reason), 1000), auth.uid(), jwt_email())
    on conflict do nothing;
    if found then
      v_count := v_count + 1;
      perform p360_log(p.id, 'Re-consent requested', 'staff', jsonb_build_object(
        'form', coalesce(nullif(d.title, ''), d.record_label), 'version', v_version, 'reason', trim(p_reason)), auth.uid(), jwt_email());
    end if;
  end loop;
  return v_count;
end;
$$;

create or replace function site360_cancel_reconsent(p_flag uuid, p_reason text)
returns void
language plpgsql security definer set search_path = public as $$
declare
  f participant_reconsent_flags;
begin
  select * into f from participant_reconsent_flags where id = p_flag;
  if f.id is null or auth.uid() is null or not p360_staff_can(f.participant_id) or f.resolved_at is not null or f.cancelled_at is not null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required' using errcode = 'P0001'; end if;
  update participant_reconsent_flags set cancelled_at = now(), cancelled_by = auth.uid(), cancelled_by_email = jwt_email(),
         cancel_reason = left(trim(p_reason), 1000)
   where id = f.id;
  perform p360_log(f.participant_id, 'Re-consent request cancelled', 'staff', jsonb_build_object(
    'form', f.form_title, 'version', f.form_version, 'reason', trim(p_reason)), auth.uid(), jwt_email());
end;
$$;

------------------------------------------------------------------------------
-- Withdrawal (FDA 2008: data collected before withdrawal stays)
------------------------------------------------------------------------------
create or replace function site360_withdraw_participant(p_participant uuid, p_type text, p_reason text)
returns table (status text, withdrawal_type text, withdrawn_at timestamptz)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  p participants;
  v_from text;
  v_reason text := trim(coalesce(p_reason, ''));
  v_to text;
begin
  if auth.uid() is null or not p360_staff_can(p_participant) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if length(v_reason) < 3 or length(v_reason) > 1000 then raise exception 'reason_required' using errcode = 'P0001'; end if;
  select * into p from participants where id = p_participant for update;
  v_from := site360_status_key(p.status);

  if p_type in ('treatment_stopped', 'visits_stopped') then
    if v_from not in ('enrolled', 'randomized', 'active', 'follow_up') then
      raise exception 'bad_withdrawal' using errcode = 'P0001', detail = coalesce(nullif(v_from, ''), 'none');
    end if;
    v_to := 'follow_up';
  elsif p_type = 'consent_withdrawn' then
    if v_from not in ('', 'screening', 'enrolled', 'randomized', 'active', 'follow_up') then
      raise exception 'bad_withdrawal' using errcode = 'P0001', detail = coalesce(nullif(v_from, ''), 'none');
    end if;
    v_to := 'withdrawn';
  else
    raise exception 'bad_withdrawal' using errcode = 'P0001', detail = coalesce(p_type, 'none');
  end if;

  update participants set
    status = v_to,
    withdrawal_type = p_type,
    withdrawal_type_at = now(),
    withdrawal_reason = left(v_reason, 1000),
    withdrawn_at = case when v_to = 'withdrawn' then now() else participants.withdrawn_at end,
    updated_at = now()
  where participants.id = p.id;

  if v_to = 'withdrawn' then
    update participant_reconsent_flags f set cancelled_at = now(), cancelled_by = auth.uid(), cancelled_by_email = jwt_email(),
           cancel_reason = 'Participant withdrew consent'
     where f.participant_id = p.id and f.resolved_at is null and f.cancelled_at is null;
  end if;

  perform p360_log(p.id, 'Participant withdrawal recorded', 'staff', jsonb_build_object(
    'from', coalesce(p.status, ''), 'to', v_to, 'withdrawal', p_type, 'reason', v_reason), auth.uid(), jwt_email());

  return query select x.status, x.withdrawal_type, x.withdrawn_at from participants x where x.id = p.id;
end;
$$;

-- The plain status change keeps every move except Withdrawn, which now needs a withdrawal type.
create or replace function site360_set_participant_status(p_participant uuid, p_status text, p_reason text)
returns table (status text, enrolled_at timestamptz, withdrawn_at timestamptz)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  p participants;
  v_from text;
  v_to text := site360_status_key(p_status);
  v_reason text := trim(coalesce(p_reason, ''));
  v_store text;
  v_allowed text[];
begin
  if auth.uid() is null or not p360_staff_can(p_participant) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if v_to = 'withdrawn' then
    raise exception 'use_withdrawal' using errcode = 'P0001';
  end if;
  if length(v_reason) < 3 or length(v_reason) > 1000 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;

  select * into p from participants where id = p_participant for update;
  v_from := site360_status_key(p.status);

  -- Forward moves only. Ended statuses (completed, withdrawn, screen failed, lost to follow-up) are final.
  v_allowed := case v_from
    when '' then array['screening', 'enrolled', 'screen_failed']
    when 'screening' then array['enrolled', 'screen_failed']
    when 'enrolled' then array['active', 'follow_up', 'completed', 'lost_to_follow_up']
    when 'randomized' then array['active', 'follow_up', 'completed', 'lost_to_follow_up']
    when 'active' then array['follow_up', 'completed', 'lost_to_follow_up']
    when 'follow_up' then array['completed', 'lost_to_follow_up']
    else array[]::text[]
  end;
  if not (v_to = any (v_allowed)) then
    raise exception 'bad_status_change' using errcode = 'P0001', detail = coalesce(nullif(v_from, ''), 'none') || ' -> ' || v_to;
  end if;

  v_store := case v_to
    when 'screen_failed' then 'screen failed'
    when 'lost_to_follow_up' then 'lost to follow-up'
    else v_to
  end;

  update participants set
    status = v_store,
    enrolled_at = case when v_to = 'enrolled' and participants.enrolled_at is null then now() else participants.enrolled_at end,
    withdrawn_at = case when v_to = 'lost_to_follow_up' then now() else participants.withdrawn_at end,
    withdrawal_reason = case when v_to = 'lost_to_follow_up' then left(v_reason, 1000) else participants.withdrawal_reason end,
    updated_at = now()
  where participants.id = p.id;

  perform p360_log(p.id, 'Participant status changed', 'staff',
                   jsonb_build_object('from', coalesce(p.status, ''), 'to', v_store, 'reason', v_reason), auth.uid(), jwt_email());

  return query select x.status, x.enrolled_at, x.withdrawn_at from participants x where x.id = p.id;
end;
$$;

------------------------------------------------------------------------------
-- Consent checks for one participant: what an inspector would ask about
------------------------------------------------------------------------------
create or replace function site360_consent_checks(p_participant uuid)
returns table (kind text, on_date date, detail text)
language plpgsql stable security definer set search_path = public as $$
declare
  p participants;
  v_first date;
begin
  if auth.uid() is null or not p360_staff_can(p_participant) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  select * into p from participants where id = p_participant;
  select min(c.signed_on) into v_first from participant_consents c where c.participant_id = p.id and c.deleted_at is null;

  if v_first is null then
    return query select 'no_consent'::text, null::date, 'No signed consent is recorded for this participant.'::text;
    return;
  end if;
  if p.enrolled_at is not null and p.enrolled_at::date < v_first then
    return query select 'enrolled_before_consent'::text, p.enrolled_at::date, 'Enrolled before the first consent date.'::text;
  end if;
  return query
    select 'ip_before_consent'::text, t.event_date, (t.txn_type || ' of study product before the first consent date.')::text
      from ip_transactions t where t.participant_id = p.id and t.event_date < v_first
    union all
    select 'diary_before_consent'::text, r.received_at_server::date, 'Diary entry received before the first consent date.'::text
      from participant_responses r where r.participant_id = p.id and r.received_at_server::date < v_first
    order by 2;
end;
$$;

revoke execute on function site360_add_participant(uuid, uuid, text, text, text, text, text, uuid, date, text, text, text),
  site360_record_consent(uuid, uuid, date, text, text, text, text), site360_void_consent(uuid, text),
  site360_flag_reconsent(uuid, uuid, uuid, uuid[], text), site360_cancel_reconsent(uuid, text),
  site360_withdraw_participant(uuid, text, text), site360_consent_checks(uuid),
  site360_set_participant_status(uuid, text, text) from public, anon;
grant execute on function site360_add_participant(uuid, uuid, text, text, text, text, text, uuid, date, text, text, text),
  site360_record_consent(uuid, uuid, date, text, text, text, text), site360_void_consent(uuid, text),
  site360_flag_reconsent(uuid, uuid, uuid, uuid[], text), site360_cancel_reconsent(uuid, text),
  site360_withdraw_participant(uuid, text, text), site360_consent_checks(uuid),
  site360_set_participant_status(uuid, text, text) to authenticated;
revoke execute on function participant_consents_guard() from public, anon, authenticated;

commit;
