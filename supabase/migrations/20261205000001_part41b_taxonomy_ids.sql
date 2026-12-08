-- Part 41b — RM-01 phases 2 and 4 (docs/part41-plan.md): every TMF360 table that names a record type by artifact
-- number also carries the stable internal id (taxonomy_artifact_id). The database fills it, from the study's pinned
-- taxonomy version where the row belongs to a study (Part 41a) and otherwise from the active reference model, and
-- keeps it in step: a direct write of the id is replaced by the resolved one, so number and id can never disagree.
-- Existing rows are backfilled; the backfill is audited like any change (owner decision Q2) and runs on closed
-- studies too (Q3: adding the id the record already implies changes no content).

create or replace function taxonomy_artifact_for_row(p_artifact_num text, p_org uuid, p_study_id uuid, p_study_code text)
returns uuid
language sql stable security definer set search_path = public as $$
  select case when p_artifact_num is null then null else coalesce(
    (select a.id from studies s
     join taxonomy_artifacts a on a.version_id = s.taxonomy_version_id and a.artifact_num = p_artifact_num
     where (p_study_id is not null and s.id = p_study_id)
        or (p_study_id is null and p_study_code is not null and s.org_id = p_org and s.study_id = p_study_code)
     order by s.created_at limit 1),
    taxonomy_artifact_for(p_artifact_num)) end
$$;
revoke all on function taxonomy_artifact_for_row(text, uuid, uuid, text) from public, anon;
grant execute on function taxonomy_artifact_for_row(text, uuid, uuid, text) to authenticated;

-- tg_argv[0]: how the row names its study: 'uuid' (studies.id), 'code' (studies.study_id) or 'none'.
create or replace function link_row_taxonomy() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  r jsonb := to_jsonb(new);
  v_id uuid;
begin
  if tg_op = 'UPDATE' and (r ->> 'artifact_num') is not distinct from (to_jsonb(old) ->> 'artifact_num')
     and (r ->> 'taxonomy_artifact_id') is not distinct from (to_jsonb(old) ->> 'taxonomy_artifact_id') then
    return new;
  end if;
  v_id := taxonomy_artifact_for_row(r ->> 'artifact_num', case when (r ->> 'org_id') ~* '^[0-9a-f-]{36}$' then (r ->> 'org_id')::uuid end,
    case when tg_argv[0] = 'uuid' then (r ->> 'study_id')::uuid end,
    case when tg_argv[0] = 'code' then r ->> 'study_id' end);
  return jsonb_populate_record(new, jsonb_build_object('taxonomy_artifact_id', v_id));
end;
$$;

do $$
declare
  t record;
begin
  for t in select * from (values
    ('placeholders', 'uuid'), ('intake_items', 'uuid'), ('findings', 'uuid'), ('sign_requests', 'uuid'), ('import_items', 'uuid'),
    ('document_queries', 'code'), ('document_validations', 'code'),
    ('file_plan_steps', 'none'), ('plan_template_items', 'none'), ('artifact_field_rules', 'none'), ('document_templates', 'none'),
    ('org_document_types', 'none')) as x(tbl, kind)
  loop
    execute format('alter table %I add column if not exists taxonomy_artifact_id uuid references taxonomy_artifacts(id)', t.tbl);
    execute format('create index if not exists %I on %I (taxonomy_artifact_id)', t.tbl || '_taxonomy_artifact', t.tbl);
    execute format('drop trigger if exists a0_link_taxonomy on %I', t.tbl);
    execute format('create trigger a0_link_taxonomy before insert or update on %I for each row execute function link_row_taxonomy(%L)', t.tbl, t.kind);
  end loop;
end $$;

-- Backfill (audited by each table's own triggers). Closed studies are read-only to users; this adds only the id.
set local app.study_lifecycle = 'on';
update placeholders set taxonomy_artifact_id = taxonomy_artifact_for_row(artifact_num, org_id, study_id, null), change_reason = 'Stable record-type id added (RM-01)' where artifact_num is not null and taxonomy_artifact_id is null;
update intake_items set taxonomy_artifact_id = taxonomy_artifact_for_row(artifact_num, org_id, study_id, null), change_reason = 'Stable record-type id added (RM-01)' where artifact_num is not null and taxonomy_artifact_id is null;
update findings set taxonomy_artifact_id = taxonomy_artifact_for_row(artifact_num, org_id, study_id, null) where artifact_num is not null and taxonomy_artifact_id is null;
update sign_requests set taxonomy_artifact_id = taxonomy_artifact_for_row(artifact_num, org_id, study_id, null) where artifact_num is not null and taxonomy_artifact_id is null;
-- Import items only in draft batches: filed and cancelled batches are frozen, and a change to a checked batch would send
-- it back to draft (import_items_guard), so those keep no id; they are history, not live data.
update import_items i set taxonomy_artifact_id = taxonomy_artifact_for_row(i.artifact_num, i.org_id, i.study_id, null), change_reason = 'Stable record-type id added (RM-01)'
where i.artifact_num is not null and i.taxonomy_artifact_id is null and exists (select 1 from import_batches b where b.id = i.batch_id and b.status = 'draft');
update document_queries set taxonomy_artifact_id = taxonomy_artifact_for_row(artifact_num, org_id, null, study_id) where artifact_num is not null and taxonomy_artifact_id is null;
update document_validations set taxonomy_artifact_id = taxonomy_artifact_for_row(artifact_num, case when org_id::text ~* '^[0-9a-f-]{36}$' then org_id::text::uuid end, null, study_id) where artifact_num is not null and taxonomy_artifact_id is null;
update file_plan_steps set taxonomy_artifact_id = taxonomy_artifact_for_row(artifact_num, org_id, null, null), change_reason = 'Stable record-type id added (RM-01)' where artifact_num is not null and taxonomy_artifact_id is null;
update plan_template_items set taxonomy_artifact_id = taxonomy_artifact_for_row(artifact_num, org_id, null, null), change_reason = 'Stable record-type id added (RM-01)' where artifact_num is not null and taxonomy_artifact_id is null;
update artifact_field_rules set taxonomy_artifact_id = taxonomy_artifact_for_row(artifact_num, org_id, null, null), change_reason = 'Stable record-type id added (RM-01)' where artifact_num is not null and taxonomy_artifact_id is null;
update document_templates set taxonomy_artifact_id = taxonomy_artifact_for_row(artifact_num, org_id, null, null), change_reason = 'Stable record-type id added (RM-01)' where artifact_num is not null and taxonomy_artifact_id is null;
update org_document_types set taxonomy_artifact_id = taxonomy_artifact_for_row(artifact_num, org_id, null, null), change_reason = 'Stable record-type id added (RM-01)' where artifact_num is not null and taxonomy_artifact_id is null;
set local app.study_lifecycle = 'off';

notify pgrst, 'reload schema';
