-- Research360 removed from the product (2026-10-20, commit 8f907ff).
-- Both tables held 0 rows on PROD and DEV when checked; nothing depends on them (no views, functions or inbound FKs).
-- These were AI query logs, not GxP trial records, so dropping is not a soft-delete exception.
drop table if exists public.research360_saved;
drop table if exists public.research360_queries;
