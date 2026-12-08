-- ISF document owner. The ISF "Add document" form (app/site360/isf/page.tsx, since c102285 on 2026-09-18) saves an
-- owner, but the column was only ever added on DEV by the unreleased Part 10 migration. On PROD every ISF upload
-- failed to create its row. Adding only (nullable column, no data change); already present on DEV.

alter table isf_documents add column if not exists owner text;

-- Make PostgREST see the new column straight away.
notify pgrst, 'reload schema';
