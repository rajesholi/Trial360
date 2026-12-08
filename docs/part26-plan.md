# Part 26 — Traceability review, access fixes, Collaboration step, organisation document types, ingestion API

## 26a — Traceability reviewed against the Baseline wording (done)
`docs/validation/requirements.csv` now carries the wording of every requirement from the eTMF Development Plan v0.2
Baseline (and ENT-01..13 from docs/part15-20-plan.md). `coverage-notes.csv` was rewritten for all 214 IDs against that
wording; requirement IDs cited in code comments, test titles and plans were corrected (see change-control.md). The
traceability script derives each status from the reviewed coverage, so a requirement that is not (fully) built is never
shown as verified. New tests: health trend (HLT-06) and a screen check (PLT-03, STU-01, STU-05, USR-01, VWR-01).

## 26b — Fixes found by the review
- **D89 Duplicate warnings never identify a hidden record (AZB-09).** When the matching document is one the uploader
  cannot read (another site, a zone they lack, blinded), the intake item says only that the file cannot be accepted:
  no title, no link. A hidden match by name only is not reported.
- **D90 Task assignment respects the assignee's scope (AZB-11).** Reassigning a task to a person checks that they can
  reach the study, the document's site/country and its zone. Task rows are visible only with their document.
- **D91 A new file clears the certification (CCP-06).** When a certified document gets a new file version, the database
  clears the certified mark and audits it; the new version needs its own certification.

## 26c — Collaboration step (WFL-02)
- **D92** A File Plan can start with one or more **Collaboration** steps before its QC steps (Baseline timeline: … Filed →
  Collaboration → Inbound QC → Post-Approval QC → Final). A collaboration task goes to a contributing role (upload
  permission); the assignee comments and marks it done (no signature: it is not a QC decision). Then the first QC step
  opens on the current file. A plan must still contain a QC step. Collaboration tasks appear in Study Tasks and the
  document timeline.

## 26d — Organisation document types (RM-07)
- **D93** `org_document_types`: an organisation's own document type names (e.g. "Monitoring Visit Report – Interim"),
  each mapped to one record type of the taxonomy. Administrators and TMF leads add and retire them with a reason
  (audited; never deleted). In Document Intake the type list offers them; choosing one sets the mapped artifact and
  the suggested title carries the organisation's name (`{doc_type}` token; default "{doc_type} - {site|country|study}").
  The choice is stored on the intake item and the filed document.

## 26e — Ingestion API (MIG-10)
- **D94 API keys per organisation.** Administrators create named keys (shown once, stored as SHA-256) and revoke them
  with a reason; every create, use summary and revoke is audited. Keys only ingest documents (scope `intake`).
- **D95 Same path as manual intake.** `POST /api/v1/ingest/uploads` returns a signed upload URL for
  `<org>/<study>/<sha256>.<ext>`; `POST /api/v1/ingest/documents` registers the stored file: the server re-hashes it,
  runs the duplicate checks and creates a Document Intake item (source `api`, with the key, source system and external
  ID) that study staff index and file like any other. `GET /api/v1/ingest/documents/{id}` returns its status.
  Closed, archived and training studies refuse ingestion. Guide: `docs/api/ingestion.md`.

## Verification
`tests/integration/part26.test.ts`, `tests/e2e/part26.mjs`, plus the existing QC, intake and certified-copy suites.
