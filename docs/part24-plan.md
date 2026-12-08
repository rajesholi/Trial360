# Part 24 — Intake completeness, idle sign-out, integrity re-checks, Super User and Trial Administrator, activity feed

Baseline gaps closed or narrowed: **IDX-04** (author, receipt date, certified-copy flag, long comments), **IDX-07**
(timeline step: expiry date and milestone), **IDX-01** (side-by-side preview), **STG-08** (intake list view),
**STG-09** (export from intake; delete = reject), **PLT-06** (idle session timeout), **DI-07** (scheduled re-hash),
**USR-02** (Super User), **USR-03** (Trial Administrator), **PLT-04** (activity feed).
Migration `20261114000001_part24_intake_roles_idle`.

## Decisions

- **D76 More indexing fields.** Intake items and documents gain `author`, `received_date` and
  `received_as_certified_copy` (the file arrived as a certified copy from elsewhere; different from certifying a copy
  ourselves, which stays the signed Part 13b action). Comments allow 64,000 characters. All are copied at filing,
  frozen on Final documents and snapshotted with the other metadata.
- **D77 Define timeline** is an optional step on the intake form: expiry date and the study milestone the document
  belongs to (`milestone_id`, same study only). Expiry date can now be a required field at intake too.
- **D78 Preview beside the form.** Each intake item can show its file next to the indexing fields (PDF and images);
  the server issues a 60-second link after checking the caller can see the item.
- **D79 Intake list view and export.** A compact table of all items (file, source, received, artifact, title, version,
  level, owner, integrity/duplicate, missing fields) and "Export selected" (CSV). Intake items are never deleted:
  "delete" is Reject with a reason (bulk reject already exists).
- **D80 Idle sign-out.** Administrators set an idle timeout per organisation (5–480 minutes, off by default, audited
  with a reason). The app warns one minute before and then signs the user out; unsaved changes are lost, so the
  warning says so.
- **D81 Scheduled integrity re-check.** The nightly job re-hashes the stored files of up to 200 documents, oldest
  check first. Mismatches and missing files are recorded on the file version and in the audit trail, and the existing
  rule (RUL-UNVERIFIED-FILE) raises a finding.
- **D82 Two new roles.** **Super User**: read-only across all studies of the organisation (study access, documents,
  audit trail, gap analysis, portfolio), no changes. **Trial Administrator**: runs the studies they are a member of
  (study settings, directory, documents, QC submission, audit trail) but has no organisation-wide user or approval
  rights. A training-only flag still limits both.
- **D83 Activity feed.** "My activity" lists the caller's background jobs across studies (exports, archive packages,
  imports) with status, newest first.

## Verification
- `tests/integration/part24.test.ts`, `tests/e2e/part24.mjs`.
