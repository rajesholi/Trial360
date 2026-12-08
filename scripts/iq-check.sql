-- Installation qualification (IQ): confirms that an environment has every database object the released
-- TMF360 version depends on, with row-level security on, guard triggers present and storage private.
-- Run read-only against the target:  npx supabase db query --linked -f scripts/iq-check.sql
-- Every row must say PASS; record the output in the IQ report (docs/validation/iq-oq-pq-protocol.md).
with expected_tables(name) as (values
  ('documents'), ('audit_trail'), ('document_file_versions'), ('document_metadata_versions'), ('intake_items'),
  ('taxonomy_versions'), ('taxonomy_artifacts'), ('tmf_config'), ('study_countries'), ('study_sites'), ('milestones'),
  ('document_tasks'), ('qc_decisions'), ('signature_events'), ('reauth_proofs'), ('placeholders'), ('deletion_requests'),
  ('revision_requests'), ('rules'), ('findings'), ('health_snapshots'), ('inspection_sessions'), ('inspection_session_secrets'),
  ('inspection_requests'), ('inspection_activity'), ('export_jobs'), ('retention_policies'), ('legal_holds'),
  ('risk_settings'), ('risk_factor_weights'), ('oversight_activities'), ('ai_settings'), ('ai_recommendations'),
  ('import_batches'), ('import_items'), ('import_mappings'), ('certified_copies'),
  -- Parts 15–20 (ENT)
  ('countries'), ('study_lifecycle_events'), ('protocol_amendments'), ('amendment_site_acknowledgements'),
  -- Part 22
  ('artifact_field_rules'), ('document_annotations'),
  ('document_number_counters'), ('document_templates'), ('document_renditions'),
  ('org_document_types'), ('api_keys'),
  ('user_notifications'), ('study_certifiers'),
  ('oversight_reviews'), ('oversight_queries'), ('signature_matrix'),
  ('navigator_saved_views'),
  -- Part 39
  ('readiness_checklists'), ('readiness_checklist_items'), ('readiness_checks'), ('readiness_check_answers'),
  -- Part 40
  ('custom_reports')
),
expected_functions(name) as (values
  ('compute_audit_hash'), ('verify_audit_chain'), ('can_access_study_id'), ('has_org_permission'), ('file_intake_item'),
  ('submit_for_qc'), ('complete_qc_task'), ('delete_document'), ('restore_document'), ('decide_deletion'), ('reclassify_document'),
  ('request_revision'), ('evaluate_study'), ('inspection_auth'), ('inspection_in_scope'), ('inspection_documents'),
  ('create_export_job'), ('close_study'), ('reopen_study'), ('place_legal_hold'), ('release_legal_hold'), ('create_archive_job'),
  ('risk_events'), ('complete_oversight'), ('ai_feature_enabled'), ('settle_ai_recommendations'), ('run_import_dry_run'),
  ('reconcile_import'), ('accept_import'), ('certify_document'),
  ('transition_study'), ('study_banner_state'), ('register_amendment'), ('acknowledge_amendment'), ('record_reconsent'),
  ('can_act_for_site'), ('import_studies'), ('import_sites'),
  ('metadata_gaps'), ('add_annotation'), ('resolve_annotation'),
  ('document_number_prefix'), ('documents_number'), ('add_intake_from_template'), ('set_study_training'), ('set_user_training'),
  ('intake_items_milestone_guard'), ('study_site_scope'), ('site_scope_ok'), ('site_scope_ok_id'), ('documents_site_scope_guard'), ('study_members_sites_guard'),
  ('document_visible_to'), ('study_site_scope_for'), ('site_scope_ok_for'), ('document_zone_level_for'), ('complete_collaboration_task'), ('org_document_type_apply'),
  ('task_overdue_recipients'), ('set_certify_designated_only'), ('study_certifiers_guard'),
  ('oversight_matching'), ('oversight_preview'), ('initiate_oversight'), ('complete_oversight_review'), ('close_oversight_query'),
  ('validate_planned_steps'), ('planned_steps_guard'), ('sync_document_file_plan'), ('task_group_members'), ('open_qc_task'),
  ('navigator_saved_views_guard'), ('certify_documents'),
  ('start_readiness_check'), ('complete_readiness_check'), ('install_standard_readiness_checklists'), ('custom_reports_guard'),
  ('taxonomy_artifact_in_study'), ('taxonomy_artifact_for_row'), ('link_row_taxonomy')
),
expected_triggers(name, tbl) as (values
  ('audit_trail_hash_chain', 'audit_trail'), ('documents_workflow_guard', 'documents'), ('documents_x_post_filing_guard', 'documents'),
  ('documents_legal_hold_guard', 'documents'), ('aa_closed_study_guard', 'documents'), ('documents_certified_guard', 'documents'),
  ('zz_access_audit', 'user_roles'), ('inspection_activity_append_only', 'inspection_activity'), ('ai_recommendations_guard', 'ai_recommendations'),
  ('import_items_zz_guard', 'import_items'), ('import_batches_zz_guard', 'import_batches'), ('certified_copies_append_only', 'certified_copies'),
  ('studies_lifecycle_guard', 'studies'), ('studies_lifecycle_insert', 'studies'), ('study_members_guard', 'study_members'),
  ('aa_closed_study_guard', 'protocol_amendments'), ('aa_closed_study_guard', 'amendment_site_acknowledgements'),
  ('documents_required_fields_guard', 'documents'), ('aa_closed_study_guard', 'document_annotations'),
  ('documents_zz_number', 'documents'), ('document_templates_a_guard', 'document_templates'), ('studies_training_guard', 'studies'), ('user_roles_training_guard', 'user_roles'),
  ('intake_items_d_milestone', 'intake_items'), ('documents_site_scope_guard', 'documents'), ('study_members_sites_guard', 'study_members'),
  ('intake_items_e_org_type', 'intake_items'), ('documents_org_type', 'documents'), ('api_keys_a_guard', 'api_keys'), ('org_document_types_a_guard', 'org_document_types'),
  ('user_notifications_guard', 'user_notifications'), ('study_certifiers_a_guard', 'study_certifiers'),
  ('intake_items_f_planned_steps', 'intake_items'), ('documents_planned_steps', 'documents'),
  ('aa_closed_study_guard', 'oversight_reviews'), ('aa_closed_study_guard', 'oversight_queries'),
  ('navigator_saved_views_a_guard', 'navigator_saved_views'),
  ('readiness_checks_b_guard', 'readiness_checks'), ('readiness_check_answers_b_guard', 'readiness_check_answers'),
  ('aa_closed_study_guard', 'readiness_checks'), ('aa_closed_study_guard', 'readiness_check_answers'),
  ('custom_reports_b_guard', 'custom_reports'),
  ('a0_link_taxonomy', 'placeholders'), ('a0_link_taxonomy', 'intake_items'), ('a0_link_taxonomy', 'findings'), ('a0_link_taxonomy', 'file_plan_steps'),
  ('a0_link_taxonomy', 'artifact_field_rules'), ('a0_link_taxonomy', 'org_document_types'), ('a0_link_taxonomy', 'plan_template_items')
)
select 'table ' || e.name as item, case when c.oid is not null then 'PASS' else 'FAIL: missing' end as result
from expected_tables e left join pg_class c on c.relname = e.name and c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
union all
select 'RLS on ' || e.name, case when c.relrowsecurity then 'PASS' else 'FAIL: row-level security off' end
from expected_tables e join pg_class c on c.relname = e.name and c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
union all
select 'function ' || e.name, case when exists (select 1 from pg_proc p where p.proname = e.name and p.pronamespace = 'public'::regnamespace) then 'PASS' else 'FAIL: missing' end
from expected_functions e
union all
select 'trigger ' || e.name || ' on ' || e.tbl, case when exists (select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid where t.tgname = e.name and c.relname = e.tbl and not t.tgisinternal) then 'PASS' else 'FAIL: missing' end
from expected_triggers e
union all
select 'storage bucket ' || b, case when exists (select 1 from storage.buckets where id = b and not public) then 'PASS' else 'FAIL: missing or public' end
from (values ('Documents'), ('exports')) v(b)
union all
select 'index ' || i, case when exists (select 1 from pg_indexes where schemaname = 'public' and indexname = i) then 'PASS' else 'FAIL: missing' end
from (values ('studies_org_code'), ('documents_study_status'), ('audit_trail_document'), ('study_members_user'), ('documents_number_unique')) v(i)
union all
select 'study_members not readable across organisations', case when not exists (select 1 from pg_policies where tablename = 'study_members' and cmd = 'SELECT' and qual = 'true') then 'PASS' else 'FAIL: open policy' end
union all
select 'secrets table has no user policies', case when not exists (select 1 from pg_policies where tablename in ('inspection_session_secrets', 'reauth_proofs')) then 'PASS' else 'FAIL: policy present' end
union all
select 'roles Super User and Trial Administrator have permissions', case when (select count(distinct role) from role_permissions where role in ('Super User', 'Trial Administrator')) = 2 then 'PASS' else 'FAIL: missing role permissions' end
union all
select 'documents read policy applies site access', case when exists (select 1 from pg_policies where tablename = 'documents' and policyname = 'documents study read' and qual like '%site_scope_ok%') then 'PASS' else 'FAIL: site check missing' end
union all
select 'API key hashes are not readable by users', case when not exists (select 1 from information_schema.column_privileges where table_name = 'api_keys' and column_name = 'key_hash' and grantee = 'authenticated' and privilege_type = 'SELECT') then 'PASS' else 'FAIL: key_hash readable' end
union all
select 'Trial Administrator cannot upload documents', case when not exists (select 1 from role_permissions where role = 'Trial Administrator' and permission in ('upload_document', 'submit_document')) and exists (select 1 from role_permissions where role = 'Trial Administrator' and permission = 'delete_document') then 'PASS' else 'FAIL: role matrix' end
union all
select 'signature matrix has 12 actions', case when (select count(*) from signature_matrix) = 12 then 'PASS' else 'FAIL: signature matrix' end
union all
select 'study story: 8 steps, 10 artifacts, reference tables read-only', case when (select count(*) from story_steps where is_active) = 8
  and (select count(*) from story_step_artifacts) = 10
  and not has_table_privilege('authenticated', 'story_steps', 'INSERT') and not has_table_privilege('authenticated', 'story_step_artifacts', 'UPDATE')
  and (select bool_and(relrowsecurity) from pg_class where relname in ('story_steps', 'story_step_artifacts')) then 'PASS' else 'FAIL: story reference data' end
union all
select 'story_expect runs as the caller', case when exists (select 1 from pg_proc where proname = 'story_expect' and not prosecdef)
  and not has_function_privilege('anon', 'story_expect(uuid,text,text,uuid,uuid)', 'execute') then 'PASS' else 'FAIL: story_expect' end
union all
select 'Part 32e: signing, lockout and password tables are append-only, RLS on, not writable by users', case when
  (select count(*) from pg_class c where c.relname in ('esignature_acknowledgements', 'signing_sessions', 'auth_attempts', 'account_lock_events', 'user_password_changes', 'system_releases', 'trust_requests') and c.relrowsecurity) = 7
  and (select count(distinct event_object_table) from information_schema.triggers where trigger_name like '%append_only' and event_object_table in ('esignature_acknowledgements', 'signing_sessions', 'auth_attempts', 'account_lock_events', 'user_password_changes', 'system_releases', 'trust_requests')) = 7
  and not has_table_privilege('authenticated', 'esignature_acknowledgements', 'INSERT') and not has_table_privilege('authenticated', 'auth_attempts', 'INSERT')
  and not has_table_privilege('authenticated', 'account_lock_events', 'INSERT') and not has_table_privilege('authenticated', 'system_releases', 'INSERT')
  and not has_table_privilege('anon', 'trust_requests', 'SELECT') and not has_table_privilege('authenticated', 'trust_requests', 'SELECT')
  then 'PASS' else 'FAIL: Part 32 tables' end
union all
select 'Part 32e: account and password helpers are server-only', case when not exists (
  select 1 from unnest(array['auth_user_by_email(text)', 'effective_security_policy(uuid)', 'auth_failure_count(uuid)', 'account_locked_until(uuid)', 'password_set_at(uuid)']) f
  where has_function_privilege('anon', f, 'execute') or has_function_privilege('authenticated', f, 'execute')) then 'PASS' else 'FAIL: helper callable by users' end
union all
select 'Part 32e: lockout and password-expiry settings in range', case when not exists (select 1 from org_security_settings
  where max_failed_attempts not between 3 and 10 or lockout_minutes not between 5 and 1440 or (password_max_age_days is not null and password_max_age_days not between 30 and 365))
  then 'PASS' else 'FAIL: settings out of range' end
union all
select 'Part 33b: product type and plan applicability guarded', case when
  exists (select 1 from information_schema.columns where table_name = 'studies' and column_name = 'product_type')
  and exists (select 1 from information_schema.columns where table_name = 'plan_template_items' and column_name = 'applies_to')
  and exists (select 1 from pg_trigger where tgname = 'studies_product_type_guard' and tgrelid = 'public.studies'::regclass)
  and not has_function_privilege('anon', 'set_study_product_type(uuid,text,text)', 'execute')
  and not has_function_privilege('anon', 'install_device_pack(text)', 'execute')
  and (select count(*) from taxonomy_artifacts a join taxonomy_versions v on v.id = a.version_id where v.status = 'active' and v.model = 'TMF Reference Model' and not a.sponsor_doc and a.device_sponsor_doc) = 2
  then 'PASS' else 'FAIL: Part 33b' end
union all
select 'Part 33c: check-out guard and functions installed', case when
  exists (select 1 from pg_trigger where tgname = 'documents_checkout_guard' and tgrelid = 'public.documents'::regclass)
  and not has_function_privilege('anon', 'checkout_document(uuid,text)', 'execute')
  and not has_function_privilege('authenticated', 'checkout_target(uuid)', 'execute')
  and not exists (select 1 from documents where checked_out_by is not null and status <> 'Draft')
  then 'PASS' else 'FAIL: Part 33c' end
union all
select 'Navigator planner statistics present (DEV-2026-10-14-01)', case when
  (select count(*) from pg_statistic_ext where stxname in ('tmf_config_org_study_stats', 'documents_org_study_stats')) = 2
  then 'PASS' else 'FAIL: missing planner statistics' end
union all
select 'Part 36a/37a: Sign360 tables, RLS, guards and server-only functions', case when
  (select count(*) from pg_class where relnamespace = 'public'::regnamespace and relrowsecurity
     and relname in ('sign_requests', 'sign_signers', 'sign_fields', 'sign_events', 'sign_invitations')) = 5
  and (select count(*) from pg_trigger t join pg_class c on c.oid = t.tgrelid where (t.tgname, c.relname) in
     (('sign_events_chain', 'sign_events'), ('sign_events_append_only', 'sign_events'), ('sign_requests_guard', 'sign_requests'),
      ('sign_signers_guard', 'sign_signers'), ('sign_fields_guard', 'sign_fields'))) = 5
  and not has_table_privilege('authenticated', 'sign_events', 'INSERT') and not has_table_privilege('authenticated', 'sign_requests', 'UPDATE')
  and not has_table_privilege('authenticated', 'sign_invitations', 'SELECT') and not exists (select 1 from pg_policies where tablename = 'sign_invitations')
  and not has_function_privilege('authenticated', 'sign360_complete(uuid,text,text,bigint,uuid)', 'execute')
  and not has_function_privilege('authenticated', 'sign360_user_by_email(text)', 'execute')
  and not has_function_privilege('anon', 'sign360_sign(uuid,uuid)', 'execute')
  then 'PASS' else 'FAIL: Sign360' end
union all
select 'Fix 11: export_job_parts with RLS, append-only guard and server-only writes', case when
  (select relrowsecurity from pg_class where relnamespace = 'public'::regnamespace and relname = 'export_job_parts')
  and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'export_jobs' and column_name = 'part_count')
  and (select count(*) from pg_trigger t join pg_class c on c.oid = t.tgrelid where c.relname = 'export_job_parts'
       and t.tgname in ('export_job_parts_guard', 'export_job_parts_no_truncate')) = 2
  and not has_table_privilege('authenticated', 'export_job_parts', 'INSERT') and not has_table_privilege('authenticated', 'export_job_parts', 'UPDATE')
  then 'PASS' else 'FAIL: export_job_parts' end
union all
select 'OWASP A06: rate_events append-only, rate_take server-only', case when
  (select relrowsecurity from pg_class where relnamespace = 'public'::regnamespace and relname = 'rate_events')
  and not exists (select 1 from pg_policies where tablename = 'rate_events')
  and (select count(*) from pg_trigger t join pg_class c on c.oid = t.tgrelid where c.relname = 'rate_events'
       and t.tgname in ('rate_events_append_only', 'rate_events_no_truncate')) = 2
  and not has_function_privilege('authenticated', 'rate_take(uuid,text,integer,integer,uuid)', 'execute')
  and not has_function_privilege('anon', 'rate_take(uuid,text,integer,integer,uuid)', 'execute')
  then 'PASS' else 'FAIL: rate limits' end
union all
select 'Sign360 event chains valid (all requests)', case when not exists (
  select 1 from sign_requests r where (select coalesce(bool_and(v.is_valid), true) from verify_sign360_events(r.id) v) is not true
) then 'PASS' else 'FAIL: broken Sign360 chain' end
union all
select 'every document has an ID', case when not exists (select 1 from documents where document_number is null and org_id is not null) then 'PASS' else 'FAIL: unnumbered documents' end
union all
select 'audit chain valid (all organisations)', case when not exists (
  select 1 from organizations o where exists (select 1 from audit_trail a where a.org_id = o.id) and (select coalesce(bool_and(v.is_valid), true) from verify_audit_chain(o.id) v) is not true
) then 'PASS' else 'FAIL: broken chain' end
order by 1;
