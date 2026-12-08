# Part 70: Site Activation checklist with an audit trail (Site360)

Owner said "go" on 2026-12-07 (recommended next item after Part 62). Scope: Site360 only (rule 2).

## What the check found (2026-12-07)
- `app/site360/page.tsx:380-402` writes `site_activation_items` straight from the browser: insert, update of any field.
  No audit entry, no reason, no who or when. `completed_at` / `completed_by` exist but are never set.
- Policies "org isolation" and "site360 study access" are `ALL`, and `authenticated` has insert, update, **delete** and
  truncate: anyone in the organisation can hard delete an item from the browser console (rule 9).
- Opening a study with no checklist inserts the 11 default items for **any** role, an Auditor included (DEV has 2,134
  rows from tests doing this).
- PROD: 12 items, one site and study, all Open, no initials or comments yet, created 2026-11-26 to 2026-12-07.
  No triggers or check constraints on the table.

## Decisions
- D244 Writes only through `/api/v1/site360/activation` and security-definer functions (same pattern as 62b):
  select-only RLS on the organisation, insert/update/delete/truncate revoked. Server stamps who and when; every change
  goes into the Site360 audit trail with old and new values.
- D245 Statuses Open, Closed (shown as Done), N/A. Marking done needs the reviewer's initials (pre-filled from the
  user's name) and stamps who and when. Reopening, marking not applicable and restoring need a reason. Editing a done
  item, or changing an item's description, needs a reason. Not applicable items can't be edited until restored.
  Nothing is deleted.
- D246 The standard checklist (the same 11 items) is added only when a person who may record clicks "Add the standard
  checklist" on an empty list, not automatically on page load. The list lives in the database function.
- D247 Items keep their order: a `position` column (backfilled by creation time), new items at the end.
- Existing PROD items keep their text and status. Their creator is unknown (left empty).

## Build
- SQL `20270129000001_part70_site_activation.sql`: columns (position, row_version, created_by/_email, updated_*,
  completed_by_email, na_reason), status default Open + check, policies, revokes; functions `site360_act_add`,
  `site360_act_add_standard`, `site360_act_edit`, `site360_act_set_status`.
- Route `app/api/v1/site360/activation/route.ts` (GET, POST kind item/standard, PATCH action edit/status).
- `app/site360/Activation.tsx` (house design), wired in page.tsx; page.tsx stops writing to the table.
- Tests: integration `site360-activation.test.ts`, e2e `site360-activation.mjs`; workspace e2e section 7 updated.

## What changes for users
Same checklist, now with Done / Reopen / Not applicable / Restore buttons that ask for initials or a reason, and the
person and time shown on each done item. An Auditor sees the list but no buttons.
