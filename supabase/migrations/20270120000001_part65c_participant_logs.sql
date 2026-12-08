-- Part 65c: screening log and enrolment log (identification code list) for Site360. Plan: docs/part65-plan.md.
-- ICH E6(R3) Appendix C essential records. No new data: both logs are read from participants, their consents and the
-- Participant360 audit trail. They contain names, so only site staff roles of the site's own organisation may read,
-- print or export them (Site Coordinator, Investigator, PI, Regulatory, System Administrator); sponsor and monitor
-- roles get nothing. Every print and export is written to the hash-chained audit trail with its row count and SHA-256.

begin;

create or replace function site360_is_site_staff(p_site uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from user_roles ur join sites s on s.org_id = ur.org_id
    where s.id = p_site and ur.user_id = auth.uid() and ur.is_active
      and ur.role in ('Site Coordinator', 'Investigator', 'PI', 'Regulatory', 'System Administrator')
  )
$$;
revoke execute on function site360_is_site_staff(uuid) from public, anon;
grant execute on function site360_is_site_staff(uuid) to authenticated;

-- One row per participant of the site and study; the screening log shows everyone, the enrolment log the enrolled.
create or replace function site360_participant_log(p_site uuid, p_study uuid)
returns table (participant_id uuid, participant_code text, full_name text, added_on date, status text, outcome text,
               outcome_on date, outcome_reason text, enrolled_on date, consent_on date)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not site360_is_site_staff(p_site)
     or not exists (select 1 from site_studies ss where ss.site_id = p_site and ss.study_id = p_study) then
    raise exception 'forbidden_log' using errcode = 'P0001';
  end if;
  return query
  with sf as (
    select distinct on (a.participant_id) a.participant_id, a.created_at, a.detail->>'reason' as reason
    from p360_audit_trail a
    where a.study_id = p_study and a.action = 'Participant status changed' and a.detail->>'to' = 'screen failed'
    order by a.participant_id, a.created_at desc
  ), c as (
    select pc.participant_id, min(pc.signed_on) as first_signed
    from participant_consents pc where pc.study_id = p_study and pc.site_id = p_site and pc.deleted_at is null
    group by pc.participant_id
  )
  select p.id, p.participant_code, p.full_name, p.created_at::date, p.status,
    case
      when site360_status_key(p.status) = 'screen_failed' then 'Screen failed'
      when p.enrolled_at is not null then 'Enrolled'
      when site360_status_key(p.status) = 'withdrawn' then 'Withdrew before enrolment'
      else 'In screening'
    end,
    case
      when site360_status_key(p.status) = 'screen_failed' then sf.created_at::date
      when p.enrolled_at is not null then p.enrolled_at::date
      when site360_status_key(p.status) = 'withdrawn' then p.withdrawn_at::date
      else null
    end,
    case
      when site360_status_key(p.status) = 'screen_failed' then sf.reason
      when p.enrolled_at is null and site360_status_key(p.status) = 'withdrawn' then p.withdrawal_reason
      else null
    end,
    p.enrolled_at::date, c.first_signed
  from participants p
  left join sf on sf.participant_id = p.id
  left join c on c.participant_id = p.id
  where p.site_id = p_site and p.study_id = p_study
  order by p.created_at, p.participant_code;
end;
$$;
revoke execute on function site360_participant_log(uuid, uuid) from public, anon;
grant execute on function site360_participant_log(uuid, uuid) to authenticated;

create or replace function site360_log_participant_log(p_site uuid, p_study uuid, p_kind text, p_format text, p_rows integer, p_sha256 text)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
begin
  select org_id into v_org from sites where id = p_site;
  if auth.uid() is null or v_org is null or not site360_is_site_staff(p_site)
     or not exists (select 1 from site_studies ss where ss.site_id = p_site and ss.study_id = p_study) then
    raise exception 'forbidden_log' using errcode = 'P0001';
  end if;
  if p_kind not in ('screening', 'enrolment') or p_format not in ('print', 'csv')
     or p_sha256 !~ '^[0-9a-f]{64}$' or coalesce(p_rows, -1) < 0 then
    raise exception 'bad_export' using errcode = 'P0001';
  end if;
  insert into p360_audit_trail (org_id, study_id, site_id, action, actor_type, actor_id, actor_email, detail, sequence_no, prev_hash, record_hash)
  values (v_org, p_study, p_site,
          case p_kind when 'screening' then 'Screening log ' else 'Enrolment log ' end || case p_format when 'csv' then 'exported' else 'printed' end,
          'staff', auth.uid(), jwt_email(), jsonb_build_object('rows', p_rows, 'sha256', p_sha256, 'format', p_format), 0, '', '');
end;
$$;
revoke execute on function site360_log_participant_log(uuid, uuid, text, text, integer, text) from public, anon;
grant execute on function site360_log_participant_log(uuid, uuid, text, text, integer, text) to authenticated;

commit;
