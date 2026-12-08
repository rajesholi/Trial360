-- Restore drill fingerprint (docs/validation/restore-drill-runbook.md). READ-ONLY: selects only.
-- Run on the source project just before the restore point, and on the restored project after the restore;
-- every row must match (counts may be higher on the source if records were added after the restore point).
--   npx supabase db query --linked -f scripts/restore-verify.sql                              (production, source)
--   npx supabase db query --db-url "<restored project connection string>" -f scripts/restore-verify.sql   (restored copy)

with t(name) as (values
  ('organizations'), ('user_roles'), ('studies'), ('study_members'), ('study_access_grants'),
  ('documents'), ('document_file_versions'), ('document_metadata_versions'), ('audit_trail'),
  ('signature_events'), ('qc_decisions'), ('reauth_proofs'), ('intake_items'), ('placeholders'),
  ('document_tasks'), ('certified_copies'), ('import_batches'), ('import_items'), ('export_jobs'),
  ('legal_holds'), ('retention_policies'), ('inspection_sessions'), ('inspection_activity'),
  ('sign_requests'), ('sign_events'), ('isf_documents'), ('isf_audit_trail'), ('system_releases')
)
select 'rows: ' || t.name as check_name,
       case when to_regclass('public.' || t.name) is null then 'table missing'
            else (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', t.name), false, true, '')))[1]::text end as value
from t
union all
select 'audit_trail: last sequence_no', coalesce(max(sequence_no)::text, '0') from audit_trail
union all
select 'audit_trail: last entry (UTC)', coalesce(max(created_at)::text, '-') from audit_trail
union all
select 'audit_trail: broken chain links (all organisations)',
       coalesce(sum((select count(*) from verify_audit_chain(o.id) v where not v.is_valid))::text, '0') from organizations o
union all
select 'documents: with a stored file hash', count(*)::text from documents where file_hash is not null and deleted_at is null
union all
select 'documents: sha256 of all file hashes (order-independent)',
       encode(sha256(convert_to(coalesce(string_agg(file_hash, ',' order by file_hash), ''), 'UTF8')), 'hex') from documents where file_hash is not null
union all
select 'signature_events: last signed (UTC)', coalesce(max(signed_at)::text, '-') from signature_events
order by 1;
