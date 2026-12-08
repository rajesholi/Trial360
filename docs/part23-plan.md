# Part 23 — Document IDs, title patterns, template center, derived files, training environment

Baseline gaps closed: **IDX-05** (auto-generated document ID), **IDX-06** (suggested title patterns), **STG-06** (add
from template / Document Template Center), **DI-04** (derived files: renditions, OCR text, signpost PDF), **PLT-05**
(training / production environment flag per user). Migration `20261113000001_part23_ids_templates_renditions_training`.

## Decisions

- **D71 Document ID = sponsor-study-site-artifact-sequence**, e.g. `ACME-T003-101-05.01.03-0001`. Assigned by the
  database when a document row is created, whatever the channel (intake, import, signpost, API). Sponsor = the
  organisation code (or the first letters of its name); site = site number, else country code, else `TMF`; the
  sequence counts per sponsor-study-site-artifact. The number never changes: reclassifying or moving a document to
  another site keeps it (it identifies the record, it is not a filing location). Existing documents are numbered in
  creation order by the migration. Shown as the Navigator "ID" column (searchable with the title search), in the
  document detail and the viewer.
- **D72 Title patterns live with the field rules** (`artifact_field_rules.title_pattern`). Tokens: `{artifact}`,
  `{artifact_num}`, `{study}`, `{country}`, `{site}`, `{site_name}`, `{version}`, `{effective_date}`, `{date}`,
  `{file_name}`, and any extra field key. With no pattern the suggestion is `{artifact} - {site|country|study}`.
  Document Intake shows the suggestion under Title with "Use"; it never overwrites a title the user typed.
- **D73 Document Template Center.** `document_templates` per organisation: name, artifact, version label, file
  (PDF or Office), active/retired (never deleted). Administrators and TMF leads add and retire templates with a
  reason (audited). "Add from template" in Document Intake makes a new intake item (source `template`) for the
  study: the server copies the template and writes the study, artifact and a unique instance ID into the file's
  document properties, so every copy has its own hash and the intake duplicate rules keep working. The item is then
  indexed and filed like any other; the completed version is uploaded as a new file version of the Draft.
- **D74 Derived files are separate from the original.** `document_renditions` records each derived file with the hash
  of the file it was made from: a PDF rendition of image files (PNG, JPEG) and OCR text for scans and images with no
  text layer. The original is never changed and stays the record; derived files are read-only, server-written and
  readable by whoever can see the document. OCR uses the AI service and runs only when the organisation switches
  "OCR for scans" on (off by default); OCR text also feeds full-text search (`document_text.status = 'ocr'`). Office
  files have no rendition (no converter on the platform; recorded as "unsupported"). Signposts already carry a
  generated PDF (Part 14b). Generated after filing/new file versions and by the nightly job; "Generate" in the
  document detail re-runs it. Downloads are logged.
- **D75 Training environment.** A study can be a **training study** (`studies.is_training`), set when created or
  changed while it has no documents. A user can be **training only** (`user_roles.training_only`), set by an
  administrator with a reason; training-only users reach training studies only (enforced in `can_access_study`) and
  every study they create is a training study. Training studies carry a "Training" banner, are left out of the
  portfolio, and can't host inspection sessions. Their records are audited like any other.

## Verification
- `tests/integration/part23.test.ts` (numbering format, sequence, immutability, backfill, title pattern helper,
  templates and copy, renditions + OCR with a stubbed model, training access).
- `tests/unit/titlepattern.test.ts`.
- `tests/e2e/part23.mjs` (template upload, add from template, title suggestion, ID in Navigator, training banner).
