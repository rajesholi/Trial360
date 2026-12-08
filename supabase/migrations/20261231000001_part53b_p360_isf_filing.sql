-- Part 53b: a Participant360 certified copy filed into the ISF (docs/part53b-plan.md).
-- The ISF files the record (isf_add_record, its own audit trail). This adds the Participant360 side of the link:
-- an audit entry naming the ISF record and placeholder, checked against the filed version's hash.

create or replace function p360_log_isf_filing(p_participant uuid, p_sha256 text, p_rows integer, p_record uuid, p_placeholder text)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_study uuid;
begin
  select study_id into v_study from participants where id = p_participant;
  if v_study is null or auth.uid() is null or not p360_staff_can(p_participant) then raise exception 'not_found' using errcode = 'P0002'; end if;
  if p_sha256 !~ '^[0-9a-f]{64}$' or coalesce(p_rows, -1) < 0 then raise exception 'bad_export' using errcode = 'P0001'; end if;
  -- Only a record that really holds these bytes in this study's ISF can be named.
  if not exists (select 1 from isf_document_versions v where v.document_id = p_record and v.study_id = v_study and v.file_hash = p_sha256) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform p360_log(p_participant, 'Certified copy filed to ISF', 'staff',
    jsonb_build_object('sha256', p_sha256, 'rows', p_rows, 'isf_record_id', p_record, 'placeholder', left(p_placeholder, 40)), auth.uid(), jwt_email());
end;
$$;

create or replace function p360_export_list(p_study uuid)
returns table (created_at timestamptz, action text, participant_code text, actor_email text, sha256 text, row_count integer)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_org uuid := p360_study_org(p_study);
begin
  if v_org is null or auth.uid() is null or not site360_can_access_study(v_org, p_study) then raise exception 'not_found' using errcode = 'P0002'; end if;
  return query
  select t.created_at, t.action, p.participant_code, t.actor_email, t.detail ->> 'sha256', (t.detail ->> 'rows')::int
  from p360_audit_trail t left join participants p on p.id = t.participant_id
  where t.study_id = p_study and t.action in ('Certified copy generated', 'Study data exported', 'Certified copy filed to ISF')
  order by t.created_at desc, t.sequence_no desc limit 20;
end;
$$;

revoke execute on function p360_log_isf_filing(uuid, text, integer, uuid, text) from public, anon;
grant execute on function p360_log_isf_filing(uuid, text, integer, uuid, text) to authenticated;
