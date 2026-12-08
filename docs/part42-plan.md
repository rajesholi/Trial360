# Part 42 — Trinity rebuild (/trinity)

Owner asked 2026-10-23 to rebuild `/trinity` in place (option A). Trinity stays a full page, linked from the platform
header ("AI Specialist"). It must follow the same rules as the rest of TMF360: server API, Document Intake, one source
for scores, AI output stored with provenance, study-level RLS.

## What was wrong (found 2026-10-23)
1. **Security (critical):** the seven Trinity tables (`study_vault`, `study_identity`, `trinity_chats`, `trinity_memory`,
   `inspection_questions`, `trinity_findings`, `trinity_suggestions`) had one policy each: `ALL` to role `public` with
   `using (true)`. Anyone holding the public anon key could read, change or delete every row without signing in,
   including protocol text extracted into the Vault. PROD holds one organisation's data (12 chats, 6 vault files,
   2 identity profiles, 38 questions).
2. Chat uploads inserted straight into `documents` with a browser-chosen status (bypassed Document Intake and QC).
3. Completeness and readiness were recomputed in the browser with hard-coded zone weights and the legacy `Approved`
   status, so Trinity disagreed with the Dashboard, Navigator and TMF Health.
4. The inspection simulation prompt, scoring cap and rules were built in the browser; the report was not stored.
5. Browser timestamps (`updated_at`, `generated_at`), `confirm()`/`alert()`, own colour palette.
6. "Memory" extraction (0 rows on PROD) and a chat export whose "hash" is a base64 prefix, not a hash.

## Phases
### 42a — Lock down the Trinity tables (hotfix, ships alone)
Migration `20261207000001_part42a_trinity_rls.sql`:
- Drop the seven `true` policies; revoke all from `anon`; revoke `delete`/`truncate` from `authenticated` (soft delete only).
- `study_vault`, `study_identity`: read = own org + `can_access_study`; write also needs `upload_document`.
- `trinity_chats`, `trinity_memory`: the user's own rows only, in a study they can access.
- `inspection_questions`: org members read; `run_quality_checks` writes.
- `trinity_findings`, `trinity_suggestions`: unused by any code → read only (org + study access).
The current page keeps working (it writes as the signed-in user, inside its own org and study).

### 42b — Server API (`/api/v1/studies/[studyId]/trinity/*`)
- `GET/POST chats`, `GET/PATCH chats/:id` (title, pin, archive with soft flag). Messages are appended by the server.
- `POST chats/:id/messages`: the server builds the study context from `studyCompleteness` + `studyHealth`
  + open findings + Vault text, calls the model, stores both turns with model and prompt version. No client context.
- `GET/POST vault`, `DELETE vault/:id` → soft (`is_active=false`) with a reason, audited. Protocol upload refreshes
  the study identity on the server.
- `GET/POST/PATCH inspection-questions` (org level, `run_quality_checks`; defaults seeded by the server once).
- `POST inspection-runs`, `GET inspection-runs[/:id]`: new table `trinity_inspection_runs` (uuid org/study, model,
  prompt version, inputs snapshot, per-question results, score, `requested_by`, server `created_at`; append-only).
  Only Final documents count; the score comes from the stored results, not the model's own number.
- Chat file drop: reuse `POST /studies/:id/intake` + AI classification (Part 12a); Trinity never files.

#### 42b build detail (2026-10-25)
Migration `20261211000001_part42b_trinity_api.sql` (DEV first):
- `trinity_inspection_runs` (uuid org/study, model, model_version, prompt_version, inputs, results, score, counts,
  summary, requested_by, created_at). Written only by the server (service role); readable by the study team; a guard
  trigger blocks update/delete (D202).
- Server clocks: `trinity_chats.created_at/updated_at`, `study_vault.uploaded_at`, `study_identity.extracted_at`,
  `inspection_questions.created_at` stamped by triggers; whatever a client sends is ignored (Rule 10).
- `study_vault.removed_at/removed_by/removal_reason`: removal stamped by the database when `is_active` turns false.
- AI switch `trinity` in `ai_settings` (on unless the organisation turns it off, AI-07).
Code: `lib/api/trinity.ts` (context builder, text model runner replaceable in tests, inspection scoring, identity
extraction); routes under `app/api/v1/studies/[studyId]/trinity/` (chats, chats/:id, chats/:id/messages, vault,
vault/:id, identity, inspection-runs, inspection-runs/:id) and `app/api/v1/trinity/inspection-questions[/:id]`.
Vault files go to `<org>/<study>/vault/<sha256>.<ext>`; the server re-hashes and reads the text locally (pdf.js), so
uploading costs no AI call; only a Protocol triggers identity extraction. Inspection score = (Pass + ½ Partial) ÷
answerable questions, from stored per-question verdicts; the model's own number is never used.
The legacy `/api/trinity/*`, `/api/vault/extract` and `/api/chat` routes stay until 42c moves the page over.

### 42c — New page
`app/trinity/page.tsx` becomes a thin shell; panels in their own files (`app/trinity/*.tsx`): Chat, Study Vault,
Inspection Sim (questions + run history + report). Dashboard v1 look (navy band, cards), platform tokens, built-in
confirmations, "What happens next:" lines, loading/empty/error states. Scores read from the completeness/health APIs.

#### 42c build detail (planned 2026-10-25, owner review before build)
Layout (Dashboard v1): navy band with study picker, completeness (from the API) and latest inspection score; tabs
Chat · Study Vault · Inspection. Files: `app/trinity/page.tsx` (shell), `TrinityChat.tsx`, `TrinityVault.tsx`,
`TrinityInspection.tsx`.
- Chat: chat list (pinned first, rename, pin, archive with in-page confirm), conversation, suggested questions, each
  answer labelled "AI answer from TMF data — check before acting". File drop → registered in Document Intake with the
  AI record-type suggestion; Trinity shows "Sent to Document Intake" + link. No Approve/Reject/Flag in chat.
- Study Vault: upload card (type, name, file → hash → `vault/<org>/<study>/<sha256>.<ext>` → API), list, remove with a
  reason (in-page dialog), protocol profile card (fields + model + date).
- Inspection: run button (quality roles; others see why it is disabled), run history, report per question (verdict,
  finding, evidence, regulation, action, "changed by rule" notes, filters), Excel download of a stored run,
  question bank tab (add / edit / retire with reason).
- Dropped (D200/D201 + new): Memory, chat PDF export, in-chat 5-level "document validation" (Intake pre-QC covers it;
  protocol-number match check logged as a later Intake item), the browser-built readiness score.
After release: delete `/api/trinity/*` and `/api/vault/extract` (only the old page uses them); `/api/chat` stays
(platform page uses it). `document_validations` stays read-only history.

#### Release order (42d)
1. Owner applies 42a on PROD now (independent). 2. Build 42c on DEV; owner reviews on localhost:3100.
3. e2e `tests/e2e/trinity.mjs`, compliance review, build, pre-commit. 4. PROD dry-run of 42b in begin/rollback
(no audited writes), then apply, verify, PROD IQ. 5. Push main the same hour — the 42b vault trigger refuses the OLD
page's reason-less vault removal, so migration and new page must go together. 6. Verify live (/trinity 200, new APIs
401 signed out, owner test chat). Rollback: revert the code commit; the migration is additive.

### 42d — Tests and release
Integration tests (401 / other org / happy path per endpoint; anon cannot read the tables), e2e `tests/e2e/trinity.mjs`,
compliance agent, build, then release.

## Status
- 42a live on PROD 2026-10-25 (owner applied; verified anon has no access).
- 42b/42b2/42c released 2026-10-25: tools-based chat (owner approved advanced items 1–4: look-up tools, proof links,
  streaming, guard rails), page, migrations 20261211000001 + 20261212000001. Real-model runs on DEV before release.
- Later (Tier 2, not built): "Ask this document" in the viewer, ready-made reports, consistency checks across records.

## Decisions (taken within the approved goal; owner can overrule)
- D204 A file dropped in chat goes to Document Intake (with the AI record-type suggestion when that switch is on).
- D205 The inspection report downloads as Excel now; a signed PDF later if a client asks.
- D206 Running a simulation needs `run_quality_checks`; everyone on the study reads the reports.
- D207 The chat looks facts up with read-only tools run as the user instead of a packed study summary.
- D208 Monthly Trinity AI limit per organisation, default USD 50, changed by `manage_roles` with a reason.
- D200 Drop the "Memory" feature (0 rows, unclear value, extra AI calls). Keep the table read-only for history.
- D201 Drop the chat "PDF export" (fake hash). Chats are working notes, not records; inspection reports are the record.
- D202 Inspection runs are AI output → stored like `ai_recommendations` (model, prompt version, inputs), never edited.
- D203 Keep legacy text keys (`org_id`/`study_id` as text) on the existing Trinity tables; new tables use uuid keys.

## Owner decisions
- Q1 Release 42a to PROD now, ahead of the rest. **Recommended: yes** — it is a live data exposure, the change is
  policy-only, and the current page keeps working.
