# Part 40 — Report builder (RPT-05)

Requirement: RPT-05 (Could) "Report builder for custom reports."
Migration `20261203000001_part40_custom_reports`. Built on DEV 2026-10-22; not released.

## Decisions
- **D193 Sources and fields.** A custom report reads one source of a study: documents, expected documents
  (placeholders) or workflow tasks. Each source has a fixed list of fields (number, title, artifact, zone, status,
  country, site, owner, dates, …). Only listed fields can be shown, filtered, grouped or sorted, so a definition can
  never reach other columns or tables.
- **D194 Definition.** Columns (in order), up to 10 filters (is, is not, contains, before, after, is empty, is not
  empty; all must match), optional "count by" one field, and a sort. Stored as validated JSON.
- **D195 Run as the user.** A report runs at request time with the caller's own access (row-level security, site
  scope), like the standard reports: a preview of the first 500 rows on screen and Excel export up to 50,000 rows.
  Every export is audited ("Custom report generated").
- **D196 Saving.** Reports are saved per organisation (`custom_reports`): private to their owner, or shared with the
  organisation (sharing needs `run_quality_checks`). Saved reports are not tied to one study, so one definition runs on
  any study. Removal is soft; changes are audited with the reason.
- **D197 Where.** A "Report builder" tab in Reports & exports.

## Not in scope
Cross-study reports (Portfolio covers roll-ups), charts, scheduled e-mail delivery.

## Verification
`tests/unit/reportBuilder.test.ts`, `tests/integration/part40.test.ts`, `tests/e2e/part40.mjs`, plus the existing suites.
