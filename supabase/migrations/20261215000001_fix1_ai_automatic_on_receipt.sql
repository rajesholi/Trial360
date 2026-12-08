-- Fix 1 (docs/fix1-plan.md): files received by email or the ingest API are classified automatically on receipt.
-- Nobody asked for those results, so requested_by may be empty, but only when config says how the run was
-- triggered ('email' or 'api'). Every other result still names the person who asked.
-- coalesce(): a missing trigger must fail the check (NULL would pass it).
-- NOT VALID: enforced for every new or changed row. Existing rows all have requested_by (the column was NOT NULL
-- until this migration); AI recommendations can't be changed, so a stray test row on DEV can't be repaired.
begin;

alter table ai_recommendations alter column requested_by drop not null;
alter table ai_recommendations drop constraint if exists ai_recommendations_requested_by_or_trigger;
alter table ai_recommendations add constraint ai_recommendations_requested_by_or_trigger
  check (requested_by is not null or coalesce(config ->> 'trigger', '') in ('email', 'api')) not valid;

commit;
