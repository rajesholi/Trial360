-- ISF installation check (docs/isf/plan.md): confirms an environment has every ISF database object the released ISF
-- depends on (Phases 1-5), with row-level security on, guard triggers present, server-only functions closed and the
-- CDISC ISF Reference Model v1.0 loaded. Read-only. Kept apart from scripts/iq-check.sql (TMF360) by the ISF scope rule.
-- Run:  npx supabase db query --linked -f scripts/isf-iq-check.sql   (DEV: add --project-ref ikjusswwskrkjwxovgza)
-- Every row must say PASS.
with expected_tables(name) as (values
  ('isf_documents'), ('isf_audit_trail'), ('isf_queries'), ('isf_config'), ('isf_rm_versions'), ('isf_rm_zones'), ('isf_rm_sections'),
  ('isf_rm_artifacts'), ('isf_rm_subartifacts'), ('isf_indexes'), ('isf_index_items'), ('isf_signature_events'), ('isf_reauth_proofs'),
  ('isf_document_versions'), ('isf_upload_receipts'), ('isf_ai_settings'), ('isf_ai_suggestions'),
  ('isf_restricted_sections'), ('isf_training_records'), ('isf_access_reviews')
),
expected_functions(name) as (values
  ('verify_isf_audit_chain'), ('isf_can_access_study'), ('isf_start_index'), ('isf_propose_na'), ('isf_decide_na'), ('isf_confirm_na'),
  ('isf_set_expected_count'), ('isf_add_record'), ('isf_add_version'), ('isf_move_record'), ('isf_review_record'), ('isf_archive_record'),
  ('isf_restore_record'), ('isf_add_query'), ('isf_resolve_query'), ('isf_reopen_query'), ('isf_set_ai_setting'),
  ('isf_section_visible'), ('isf_record_visible'), ('isf_set_section_restriction'), ('isf_set_training_required'), ('isf_record_training'),
  ('isf_revoke_training'), ('isf_record_access_review'), ('isf_set_access_review_months'), ('isf_study_people'),
  ('isf_file_readable'), ('isf_staging_writable')
),
expected_triggers(tbl, name) as (values
  ('isf_audit_trail', 'isf_audit_chain'), ('isf_audit_trail', 'isf_audit_append_only'), ('isf_documents', 'isf_documents_no_delete'),
  ('isf_documents', 'isf_documents_server_stamps'), ('isf_document_versions', 'isf_document_versions_append_only'),
  ('isf_indexes', 'isf_indexes_no_delete'), ('isf_index_items', 'isf_index_items_no_delete'), ('isf_queries', 'isf_queries_no_delete'),
  ('isf_signature_events', 'isf_signature_events_append_only'), ('isf_ai_suggestions', 'isf_ai_suggestions_guard'),
  ('isf_restricted_sections', 'isf_restricted_sections_no_delete'), ('isf_training_records', 'isf_training_guard'),
  ('isf_training_records', 'isf_training_records_no_delete'), ('isf_access_reviews', 'isf_access_reviews_append_only')
),
server_only(sig) as (values
  ('isf_take_receipt(uuid,uuid,uuid)'), ('isf_lock_record(uuid)'), ('isf_lock_items(uuid,uuid[])'), ('isf_require_training(uuid)'),
  ('isf_user_trained(uuid,uuid)'), ('isf_default_restrictions(isf_indexes)')
)
select 'ISF tables present' as check_name, case when not exists (select 1 from expected_tables e where to_regclass('public.' || e.name) is null)
  then 'PASS' else 'FAIL: missing ' || (select string_agg(name, ', ') from expected_tables e where to_regclass('public.' || e.name) is null) end as result
union all
select 'ISF tables have row-level security on', case when not exists (
  select 1 from expected_tables e join pg_class c on c.relname = e.name and c.relnamespace = 'public'::regnamespace where not c.relrowsecurity
) then 'PASS' else 'FAIL: RLS off' end
union all
select 'ISF functions present', case when not exists (
  select 1 from expected_functions f where not exists (select 1 from pg_proc p where p.proname = f.name and p.pronamespace = 'public'::regnamespace)
) then 'PASS' else 'FAIL: missing ' || (select string_agg(name, ', ') from expected_functions f
  where not exists (select 1 from pg_proc p where p.proname = f.name and p.pronamespace = 'public'::regnamespace)) end
union all
select 'ISF guard triggers present', case when not exists (
  select 1 from expected_triggers e where not exists (select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid where c.relname = e.tbl and t.tgname = e.name)
) then 'PASS' else 'FAIL: missing ' || (select string_agg(tbl || '.' || name, ', ') from expected_triggers e
  where not exists (select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid where c.relname = e.tbl and t.tgname = e.name)) end
union all
select 'ISF server-only functions closed to signed-in users', case when not exists (
  select 1 from server_only s where to_regprocedure(s.sig) is null or has_function_privilege('authenticated', to_regprocedure(s.sig), 'execute')
) then 'PASS' else 'FAIL: open or missing ' || (select string_agg(sig, ', ') from server_only s
  where to_regprocedure(s.sig) is null or has_function_privilege('authenticated', to_regprocedure(s.sig), 'execute')) end
union all
select 'ISF records, versions, index and controls: no browser write policies', case when not exists (
  select 1 from pg_policies p where p.schemaname = 'public' and p.cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL') and p.tablename in (
    'isf_documents', 'isf_document_versions', 'isf_indexes', 'isf_index_items', 'isf_queries', 'isf_signature_events', 'isf_ai_settings',
    'isf_ai_suggestions', 'isf_restricted_sections', 'isf_training_records', 'isf_access_reviews', 'isf_upload_receipts')
) then 'PASS' else 'FAIL: write policy on ' || (select string_agg(distinct p.tablename, ', ') from pg_policies p where p.schemaname = 'public'
  and p.cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL') and p.tablename in ('isf_documents', 'isf_document_versions', 'isf_indexes', 'isf_index_items',
  'isf_queries', 'isf_signature_events', 'isf_ai_settings', 'isf_ai_suggestions', 'isf_restricted_sections', 'isf_training_records', 'isf_access_reviews',
  'isf_upload_receipts')) end
union all
select 'CDISC ISF RM v1.0 loaded (14/71/123/400, 284 Core)', case when
  (select count(*) from isf_rm_zones z join isf_rm_versions v on v.version = z.version) = 14
  and (select count(*) from isf_rm_sections) = 71 and (select count(*) from isf_rm_artifacts) = 123
  and (select count(*) from isf_rm_subartifacts) = 400 and (select count(*) from isf_rm_subartifacts where inclusion = 'Core') = 284
  then 'PASS' else 'FAIL: reference model counts' end
union all
select 'Every ISF Index has the default restricted sections set (ISF_03.02, ISF_13.04)', case when not exists (
  select 1 from isf_indexes i where (select count(*) from isf_restricted_sections r where r.index_id = i.id and r.section_code in ('ISF_03.02', 'ISF_13.04')) <> 2
) then 'PASS' else 'FAIL: ISF Index without its restricted-section rows' end
union all
select 'ISF storage: bucket private, read and staging-upload policies only', case when
  exists (select 1 from storage.buckets where id = 'isf-documents' and not public)
  and (select count(*) from pg_policies where schemaname = 'storage' and policyname in ('isf bucket read', 'isf bucket upload')) = 2
  and not exists (select 1 from pg_policies where schemaname = 'storage' and policyname = 'isf bucket overwrite')
  and exists (select 1 from pg_policies where schemaname = 'storage' and policyname = 'isf bucket read' and qual like '%isf_file_readable%')
  and exists (select 1 from pg_policies where schemaname = 'storage' and policyname = 'isf bucket upload' and with_check like '%isf_staging_writable%')
  then 'PASS' else 'FAIL: ISF storage' end
union all
select 'ISF audit chain valid (all organisations)', case when not exists (
  select 1 from organizations o where exists (select 1 from isf_audit_trail a where a.org_id = o.id)
    and (select coalesce(bool_and(v.is_valid), true) from verify_isf_audit_chain(o.id) v) is not true
) then 'PASS' else 'FAIL: broken ISF audit chain' end
union all
-- Phase 6c (docs/isf/phase6c-plan.md): inspection links.
select 'ISF inspection links: 4 tables with RLS, secrets service-only, no user writes', case when
  (select count(*) from pg_class where relname in ('isf_inspection_sessions', 'isf_inspection_secrets', 'isf_inspection_requests', 'isf_inspection_activity') and relrowsecurity) = 4
  and not exists (select 1 from pg_policies where tablename = 'isf_inspection_secrets')
  and not exists (select 1 from pg_policies where tablename like 'isf_inspection%' and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL'))
  and not has_table_privilege('authenticated', 'isf_inspection_secrets', 'select')
  and exists (select 1 from pg_trigger where tgname = 'isf_inspection_activity_append_only')
  then 'PASS' else 'FAIL: ISF inspection tables' end
union all
select 'ISF inspection visitor functions callable by the server only', case when not exists (
  select 1 from pg_proc p where p.proname in ('isf_inspection_auth', 'isf_inspection_in_scope', 'isf_inspection_index', 'isf_inspection_records',
    'isf_inspection_record', 'isf_inspection_versions', 'isf_inspection_audit_trail', 'isf_inspection_log', 'isf_inspection_request', 'isf_inspection_audit')
    and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))
) and (select count(*) from pg_proc where proname in ('isf_inspection_auth', 'isf_inspection_in_scope', 'isf_inspection_records')) = 3
  then 'PASS' else 'FAIL: ISF inspection function grants' end
order by 1;
