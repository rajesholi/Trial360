-- Navigator / TMF Health performance (OQ deviation DEV-2026-10-14-01).
-- The "missing artifact" branch of navigator_items checks, per expected artifact, whether the study has a document of
-- that artifact. The planner multiplied the selectivities of org_id and study_id as if independent, estimated 1 row
-- per study instead of hundreds, and re-scanned every document of the study (with row-level security checks) for each
-- artifact. Cost grew with artifacts x documents: 1.6 s for a 40-document study on DEV, minutes for a real study.
-- Extended statistics tell the planner that study_id determines org_id, so it probes documents_navigator by artifact.
-- Measured on DEV: 1,574 ms -> 63 ms, same rows. Planner statistics only: no data, schema or access change.
create statistics if not exists tmf_config_org_study_stats (dependencies, ndistinct) on org_id, study_id from tmf_config;
create statistics if not exists documents_org_study_stats (dependencies, ndistinct) on org_id, study_id from documents;
analyze tmf_config;
analyze documents;
