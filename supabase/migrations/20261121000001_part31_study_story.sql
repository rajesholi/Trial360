-- Part 31 — Study Story (docs/part31-plan.md, D122–D129)
--
-- The story is computed, not stored (D122): events come from the study structure, the expected date of
-- each step's milestone, and the expected-artifact placeholders (Part 8a) that hold its evidence.
-- This migration adds only reference data and one helper:
--   * four site milestone types used as the steps' expected dates
--   * story_steps / story_step_artifacts: the journey (TMF Reference Model 3.3.1, by artifact unique ID; D123)
--   * story_expect(): makes sure the placeholder for one story requirement exists, so a document can be
--     linked to it (D125) or fulfil it when filed (D128). Runs as the caller: placeholder RLS applies.

------------------------------------------------------------------------------
-- 1. Milestone types for the steps that had none
------------------------------------------------------------------------------
insert into milestone_types (code, label, applies_to, completed_by_site_status, sort_order) values
  ('SITE_FEASIBILITY',      'Feasibility assessment', 'site', null, 5),
  ('SITE_CONTRACT',         'Site contract signed',   'site', null, 22),
  ('SITE_ETHICS_APPROVAL',  'Ethics approval',        'site', null, 24),
  ('SITE_INITIATION_VISIT', 'Site initiation visit',  'site', null, 28)
on conflict (code) do nothing;

------------------------------------------------------------------------------
-- 2. The journey (reference data, changed only by migration)
------------------------------------------------------------------------------
create table if not exists story_steps (
  code text primary key,
  label text not null,
  level text not null check (level in ('country', 'site')),
  milestone_type text not null references milestone_types(code),
  sort_order integer not null,
  depends_on text[] not null default '{}',
  is_active boolean not null default true
);

create table if not exists story_step_artifacts (
  step_code text not null references story_steps(code),
  artifact_uid text not null check (artifact_uid ~ '^\d{3}$'),
  label text not null,
  is_required boolean not null default true,
  sort_order integer not null,
  primary key (step_code, artifact_uid)
);

alter table story_steps enable row level security;
alter table story_step_artifacts enable row level security;
drop policy if exists "story steps readable" on story_steps;
create policy "story steps readable" on story_steps for select to authenticated using (true);
drop policy if exists "story step artifacts readable" on story_step_artifacts;
create policy "story step artifacts readable" on story_step_artifacts for select to authenticated using (true);
revoke insert, update, delete, truncate on story_steps, story_step_artifacts from anon, authenticated;

insert into story_steps (code, label, level, milestone_type, sort_order, depends_on) values
  ('FEASIBILITY', 'Feasibility Assessment', 'site',    'SITE_FEASIBILITY',      10, '{}'),
  ('SELECTION',   'Site Selection',         'site',    'SITE_SELECTED',         20, '{FEASIBILITY}'),
  ('CONTRACT',    'Site Contract',          'site',    'SITE_CONTRACT',         30, '{SELECTION}'),
  ('REGULATORY',  'Regulatory Approval',    'country', 'COUNTRY_APPROVAL',      40, '{}'),
  ('ETHICS',      'Ethics Approval',        'site',    'SITE_ETHICS_APPROVAL',  50, '{}'),
  ('INITIATION',  'Site Initiation Visit',  'site',    'SITE_INITIATION_VISIT', 60, '{CONTRACT,REGULATORY,ETHICS}'),
  ('ACTIVATION',  'Site Activation',        'site',    'SITE_ACTIVATED',        70, '{INITIATION,REGULATORY,ETHICS}'),
  ('FIRST_PATIENT','First Patient Enrolled','site',    'SITE_FIRST_PATIENT_IN', 80, '{ACTIVATION,REGULATORY,ETHICS}')
on conflict (code) do update set label = excluded.label, level = excluded.level, milestone_type = excluded.milestone_type,
  sort_order = excluded.sort_order, depends_on = excluded.depends_on;

insert into story_step_artifacts (step_code, artifact_uid, label, is_required, sort_order) values
  ('FEASIBILITY',  '081', 'Feasibility Documentation',            true,  1),
  ('SELECTION',    '082', 'Pre Trial Monitoring Report',          true,  1),
  ('CONTRACT',     '095', 'Clinical Trial Agreement',             true,  1),
  ('CONTRACT',     '097', 'Other Financial Agreement',            false, 2),
  ('REGULATORY',   '053', 'Regulatory Authority Decision',        true,  1),
  ('ETHICS',       '066', 'IRB or IEC Decision',                  true,  1),
  ('INITIATION',   '102', 'Trial Initiation Monitoring Report',   true,  1),
  ('INITIATION',   '104', 'Site Evidence of Training',            true,  2),
  ('ACTIVATION',   '100', 'IP Site Release Documentation',        true,  1),
  ('FIRST_PATIENT','234', 'Subject Identification Log',           true,  1)
on conflict (step_code, artifact_uid) do update set label = excluded.label, is_required = excluded.is_required, sort_order = excluded.sort_order;

------------------------------------------------------------------------------
-- 3. story_expect: the placeholder behind one story requirement (D125, D128)
------------------------------------------------------------------------------
-- Returns the placeholder for (step, artifact) at the step's level for this country/site, creating an open
-- one when there is none (a cancelled one does not count). Needs edit_study; site restrictions apply.
create or replace function story_expect(p_study uuid, p_step text, p_artifact_num text, p_country uuid, p_site uuid)
returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  s studies;
  st story_steps;
  v_country uuid := p_country;
  v_site uuid := p_site;
  v_id uuid;
  v_due date;
begin
  select * into s from studies where id = p_study;
  if not found or not can_access_study_id(p_study) then raise exception 'Not found' using errcode = '42501'; end if;
  if not has_org_permission(s.org_id, 'edit_study') then
    raise exception 'Your role does not allow managing expected artifacts' using errcode = '42501';
  end if;
  select * into st from story_steps where code = p_step and is_active;
  if not found then raise exception 'Unknown story step %', p_step; end if;
  if not exists (
    select 1 from story_step_artifacts sa
      join taxonomy_artifacts a on a.unique_id = sa.artifact_uid and a.version_id = s.taxonomy_version_id
     where sa.step_code = st.code and a.artifact_num = p_artifact_num
  ) then
    raise exception 'Artifact % is not part of %', p_artifact_num, st.label;
  end if;

  if st.level = 'site' then
    if v_site is null then raise exception 'Choose a site'; end if;
    select ss.study_country_id into v_country from study_sites ss where ss.id = v_site and ss.study_id = p_study;
    if v_country is null then raise exception 'Choose a site of this study'; end if;
  else
    v_site := null;
    if v_country is null or not exists (select 1 from study_countries c where c.id = v_country and c.study_id = p_study) then
      raise exception 'Choose a country of this study';
    end if;
  end if;
  if not site_scope_ok_id(p_study, v_country, v_site) then raise exception 'Not found' using errcode = '42501'; end if;

  select p.id into v_id from placeholders p
   where p.study_id = p_study and p.artifact_num = p_artifact_num and p.level = st.level and p.status <> 'cancelled'
     and p.study_country_id = v_country and p.study_site_id is not distinct from v_site
   order by (p.status = 'fulfilled') desc, p.created_at
   limit 1;
  if v_id is not null then return v_id; end if;

  select m.planned_date into v_due from milestones m
   where m.study_id = p_study and m.milestone_type = st.milestone_type
     and m.scope_type = st.level and m.scope_id = coalesce(v_site, v_country);

  insert into placeholders (study_id, artifact_num, level, study_country_id, study_site_id, due_date, instructions)
  values (p_study, p_artifact_num, st.level, v_country, v_site, v_due, 'Expected by the Study Story: ' || st.label)
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function story_expect(uuid, text, text, uuid, uuid) from public, anon;
grant execute on function story_expect(uuid, text, text, uuid, uuid) to authenticated;
