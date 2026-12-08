-- Fix (client readiness Day 1, due diligence KO-6): an EMS or CSV import kept the expiry date only in raw, so
-- accepted records arrived without it (found by tests/evidence/demo-evidence.evidence.ts: 4 of 4 expiry dates lost).
-- import_items gets expiry_date; the dry run maps raw expiry_date like effective_date; acceptance files it.
-- Function bodies are the Part 12b ones (unchanged on DEV, checked with pg_get_functiondef) plus these lines.

alter table import_items add column if not exists expiry_date date;

create or replace function run_import_dry_run(p_batch uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  b import_batches;
  s studies;
  i import_items;
  v_ex text[];
  v_type text; v_status text; v_site text; v_country text;
  v_art text; v_tstatus text; v_site_id uuid; v_country_id uuid;
  v_report jsonb;
begin
  b := import_batch_for(p_batch);
  if b.status in ('filed', 'cancelled') then raise exception 'This import batch is %', b.status; end if;
  select * into s from studies where id = b.study_id;
  perform set_config('app.import_flow', 'on', true);
  for i in select * from import_items where batch_id = b.id and state <> 'excluded' and state <> 'imported' loop
    v_ex := '{}';
    v_type := nullif(trim(coalesce(i.raw ->> 'document_type', '')), '');
    v_status := nullif(trim(coalesce(i.raw ->> 'status', '')), '');
    v_site := nullif(trim(coalesce(i.raw ->> 'site', '')), '');
    v_country := nullif(trim(coalesce(i.raw ->> 'country', '')), '');
    -- Mapped values, unless the person has already set one on the item (manual re-map wins).
    v_art := coalesce(i.artifact_num, (select target_value from import_mappings m where m.org_id = b.org_id and m.kind = 'document_type' and lower(trim(m.source_value)) = lower(v_type)),
                      case when v_type ~ '^\d\d\.\d\d\.\d\d$' then v_type end);
    v_tstatus := coalesce(i.target_status, (select target_value from import_mappings m where m.org_id = b.org_id and m.kind = 'status' and lower(trim(m.source_value)) = lower(v_status)),
                          case when lower(v_status) in ('final', 'approved', 'effective') then 'Final' when lower(v_status) in ('draft', 'in progress') then 'Draft' end);
    v_site_id := coalesce(i.study_site_id, (select ss.id from study_sites ss where ss.study_id = b.study_id and (ss.site_number = v_site
                   or ss.site_number = (select target_value from import_mappings m where m.org_id = b.org_id and m.kind = 'site' and lower(trim(m.source_value)) = lower(v_site))) limit 1));
    v_country_id := coalesce(i.study_country_id, (select sc.id from study_countries sc where sc.study_id = b.study_id and (sc.country_code = upper(v_country)
                   or sc.country_code = (select target_value from import_mappings m where m.org_id = b.org_id and m.kind = 'country' and lower(trim(m.source_value)) = lower(v_country))) limit 1),
                   (select study_country_id from study_sites where id = v_site_id));

    if i.file_path is null or i.verification = 'missing' then v_ex := array_append(v_ex, 'File missing'); end if;
    if i.verification = 'mismatch' then v_ex := array_append(v_ex, 'File does not match its declared hash'); end if;
    if i.verification = 'pending' and i.file_path is not null then v_ex := array_append(v_ex, 'File not verified yet'); end if;
    if v_art is null then v_ex := array_append(v_ex, ('Unmapped document type: ' || coalesce(v_type, '(empty)')));
    elsif not exists (select 1 from tmf_config c where c.org_id = b.org_id and c.study_id = s.study_id and c.type = 'artifact' and c.artifact_num = v_art and c.is_enabled) then
      v_ex := array_append(v_ex, ('Artifact ' || v_art || ' is not enabled for this study'));
    end if;
    if v_tstatus is null then v_ex := array_append(v_ex, ('Unmapped status: ' || coalesce(v_status, '(empty)'))); end if;
    if v_site is not null and v_site_id is null then v_ex := array_append(v_ex, ('Unmapped site: ' || v_site)); end if;
    if v_country is not null and v_country_id is null then v_ex := array_append(v_ex, ('Unmapped country: ' || v_country)); end if;
    if coalesce(nullif(trim(coalesce(i.title, '')), ''), nullif(trim(coalesce(i.raw ->> 'title', '')), '')) is null then v_ex := array_append(v_ex, 'Missing title'); end if;
    if i.server_hash is not null and exists (select 1 from import_items o where o.batch_id = b.id and o.id <> i.id and o.state <> 'excluded' and o.server_hash = i.server_hash) then
      v_ex := array_append(v_ex, 'Duplicate: the same file appears more than once in this batch');
    end if;
    if i.server_hash is not null and exists (select 1 from documents d where d.org_id = b.org_id and d.study_id = s.study_id and d.deleted_at is null and d.file_hash = i.server_hash) then
      v_ex := array_append(v_ex, 'Conflict: this file is already in the study''s TMF');
    end if;

    update import_items set artifact_num = v_art, target_status = v_tstatus, study_site_id = v_site_id, study_country_id = v_country_id,
      title = coalesce(nullif(trim(coalesce(title, '')), ''), nullif(trim(coalesce(raw ->> 'title', '')), '')),
      version_label = coalesce(version_label, nullif(trim(coalesce(raw ->> 'version', '')), '')),
      effective_date = coalesce(effective_date, case when raw ->> 'effective_date' ~ '^\d{4}-\d{2}-\d{2}$' then (raw ->> 'effective_date')::date end),
      expiry_date = coalesce(expiry_date, case when raw ->> 'expiry_date' ~ '^\d{4}-\d{2}-\d{2}$' then (raw ->> 'expiry_date')::date end),
      owner = coalesce(owner, nullif(trim(coalesce(raw ->> 'owner', '')), '')),
      exceptions = v_ex, state = case when cardinality(v_ex) = 0 then 'ready' else 'exception' end
    where id = i.id;
  end loop;

  select jsonb_build_object(
    'items', count(*),
    'ready', count(*) filter (where state = 'ready'),
    'exceptions', count(*) filter (where state = 'exception'),
    'excluded', count(*) filter (where state = 'excluded'),
    'by_type', coalesce((select jsonb_object_agg(k, n) from (select coalesce(artifact_num, 'unmapped') k, count(*) n from import_items where batch_id = b.id and state <> 'excluded' group by 1) x), '{}'),
    'unmapped', coalesce((select jsonb_object_agg(k, n) from (select e k, count(*) n from import_items, unnest(exceptions) e where batch_id = b.id and e like 'Unmapped%' group by 1) x), '{}'),
    'missing_metadata', count(*) filter (where 'Missing title' = any (exceptions)),
    'duplicates', count(*) filter (where exists (select 1 from unnest(exceptions) e where e like 'Duplicate%')),
    'conflicts', count(*) filter (where exists (select 1 from unnest(exceptions) e where e like 'Conflict%')),
    'unverified', count(*) filter (where exists (select 1 from unnest(exceptions) e where e like 'File%'))
  ) into v_report from import_items where batch_id = b.id;
  update import_batches set status = 'dry_run', dry_run_report = v_report, dry_run_at = now(), reconciliation = null, reconciled_at = null where id = b.id;
  perform set_config('app.import_flow', 'off', true);
  return v_report;
end;
$$;

create or replace function accept_import(p_batch uuid, p_reauth uuid) returns integer
language plpgsql security definer set search_path = public as $$
declare
  b import_batches;
  s studies;
  i import_items;
  v_sig uuid;
  v_signer text;
  v_doc uuid;
  v_n integer := 0;
  v_name text;
begin
  b := import_batch_for(p_batch);
  if b.status <> 'reconciled' then raise exception 'Reconcile the batch before accepting it'; end if;
  select * into s from studies where id = b.study_id;
  v_sig := sign_study_event(s, 'import_acceptance', 'Import reconciled and accepted', p_reauth, 'import_acceptance');
  select signer_email into v_signer from signature_events where id = v_sig;
  perform set_config('app.import_flow', 'on', true);
  perform set_config('app.qc_workflow', 'on', true);   -- the signed acceptance is the approval of imported Final records
  for i in select * from import_items where batch_id = b.id and state = 'ready' order by created_at loop
    select artifact_name into v_name from tmf_config where org_id = b.org_id and study_id = s.study_id and type = 'artifact' and artifact_num = i.artifact_num limit 1;
    insert into documents (org_id, study_id, user_id, status, artifact_num, artifact_name, custom_file_name, version, effective_date, expiry_date, owner,
      file_path, file_name, file_type, file_size, file_hash, study_country_id, study_site_id, approved_by, approved_at, signature_reason, provenance, import_item_id)
    values (b.org_id, s.study_id, auth.uid(), case when i.target_status = 'Final' then 'Approved' else 'Draft' end, i.artifact_num, v_name, i.title, i.version_label,
      i.effective_date::text, i.expiry_date::text, i.owner, i.file_path, i.file_name, i.file_type, i.file_size_bytes, i.server_hash, i.study_country_id, i.study_site_id,
      case when i.target_status = 'Final' then v_signer end, case when i.target_status = 'Final' then now()::text end,
      case when i.target_status = 'Final' then 'Imported: Import reconciled and accepted' end,
      jsonb_build_object('source_system', b.source_system, 'source_id', i.source_id, 'source_path', i.source_path, 'batch_id', b.id, 'batch', b.name,
                         'original_created', i.raw ->> 'created_date', 'original_status', i.raw ->> 'status', 'original_version', i.raw ->> 'version', 'original_type', i.raw ->> 'document_type'),
      i.id)
    returning id into v_doc;
    update import_items set state = 'imported', document_id = v_doc where id = i.id;
    v_n := v_n + 1;
  end loop;
  update import_batches set status = 'filed', accepted_by = auth.uid(), accepted_at = now(), signature_event_id = v_sig, filed_count = v_n where id = b.id;
  perform set_config('app.qc_workflow', 'off', true);
  perform set_config('app.import_flow', 'off', true);
  insert into audit_trail (user_id, org_id, action, study_id, field_changed, new_value, signature_reason)
  values (auth.uid(), b.org_id, 'Import accepted and filed (electronic signature)', s.study_id, 'import_batch:' || b.id,
          format('%s document(s) from %s', v_n, b.source_system), b.name);
  return v_n;
end;
$$;
