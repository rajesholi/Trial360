# Part 68: Source document builder (Site360)

Owner asked on 2026-12-06: "we need that, build it" (the source document workflow seen at Intake AI, research in
`Desktop/trial360-business/competitors/intake-ai.md`). Verdict: **required** by owner decision (competitive gap; every
site builds source documents for every study by hand).
Status: plan written 2026-12-06; build order 68a → 68b → 68c, each committed on its own. 68a + 68b built 2026-12-06
(local commit, not pushed; migration 20270124000001 on DEV only). 68c next.

## In plain English

Before the first participant, every site turns the protocol's Schedule of Assessments into **source documents**: one
worksheet per visit (Screening, Day 1, Week 4 ...) where staff write down what they measured (vital signs, ECG, labs,
consent version, eligibility). Today that takes days of copying tables into Word.

Part 68 adds **Source documents** to the Site360 study menu:

1. **Build the schedule.** Visits (name, day, window) and the assessments done at each one, shown as the grid sites
   know from protocols. Each assessment has its fields (for example Systolic BP, number, mmHg).
2. **AI first draft (optional, off until the site turns it on).** The AI reads the protocol filed in the ISF (and the
   sample CRF if there is one) and drafts the visits, assessments and fields, each with the protocol page it came
   from, plus a list of things it wasn't sure about. A person checks and edits everything.
3. **PI approval.** The PI approves the version with a password re-check. An approved version can't change; a change
   is a new version.
4. **Worksheets.** One PDF per visit with the study and visit header, participant code and visit date lines, every
   field, ALCOA correction instructions, "Recorded by" and "Investigator review" signature lines and the version
   footer. Print them, or file them into the ISF (Site Level Source Data Worksheet, ISF 13.03.03) in one click.

The AI never approves or files. People do.

## Design rules (fixed)
1. **Site360 only** (Rule 2). New tables are Site360 tables. The ISF files the PDFs through its own helper and
   `isf_add_record` (rights, training, audit), as Participant360 does (Part 53b).
2. **This is the Part 64b visit plan**, built now with fields added, so the visit checklist (64c) can reuse it later
   instead of a second model. A version stores its content as one validated JSON document with stable keys for each
   visit, assessment and field (64c will point at `version_id + key`).
3. **Versions, not edits.** Only a draft can change. Approve: draft → approved (PI, reauth). A newer approval retires
   the older one. Approved and retired versions are frozen by a database guard. Soft delete only (Rule 9).
4. **Server timestamps only** (Rule 10). Every change writes `site360_audit_trail` through the database functions.
5. **Manual first, AI second** (Part 63 rule). 68a and 68b work with no AI at all.
6. **AI rules**: own switch `isf_ai_settings.source_documents` (default off); the protocol text is data, never
   instructions; every AI item carries a protocol page; "AI drafted, check against the protocol" label until a
   person edits or confirms it; every run logged append-only (model, prompt version, input hashes, output); cost and
   tokens only in the internal AI cost panel (owner rule 2026-12-03). No participant data ever goes to the AI.
7. Inline styles, house design (`docs/design-system.md`), no em dashes in UI text.

## What exists and is reused
- `site360_staff_site()`, `site360_log()`, `site360_audit_trail` (Part 62a); `site360_is_study_pi()` and
  `isfReauthenticate()` (Part 64a PI signing).
- `isfStoreReceipt()` + `isf_add_record` (ISF filing from another module, Part 53b).
- ISF RM placeholder `ISF_13.03.03-05` "Site Level Source Data Worksheet"; sample CRF `ISF_01.05.16-02`.
- ISF page text `isf_text_pages` (Part 67) for the protocol text; `runModel` / `setModelRunner` (`lib/api/ai.ts`).
- `isf_ai_settings` (one row per site) for the switch; `trinity_usage` for internal cost.
- `pdf-lib` for the worksheets.

## 68a: data and the manual builder
SQL (DEV first):
- `visit_plans`: one per study per site (org, site, study, name, created_by/at, soft delete).
- `visit_plan_versions`: plan, version_no, status (`draft`, `approved`, `retired`), protocol_label, protocol and CRF
  ISF record ids, `content jsonb`, row_version, created/updated (server), approved_by/email/at, approval proof id,
  retired_at, ai_draft_id. Guard trigger: content frozen unless draft; one draft and one approved per plan.
- Functions: `site360_vp_start(study, name)`, `site360_vp_save_draft(version, content, row_version)`,
  `site360_vp_new_draft(plan)` (copy of the latest version), `site360_vp_discard_draft(version, reason)` (soft).
  Writers: Site Coordinator, Investigator, Regulatory, System Administrator; Auditors read.
- Content validated in code (zod) and checked in SQL for size: up to 40 visits, 80 assessments, 40 fields each.
  Unique keys and visit codes, windows not negative, choice fields need options.
- API: `GET/POST /api/v1/site360/source-docs` (state, start), `PUT .../versions/:id` (save draft),
  `POST .../plans/:id/new-draft`, `GET .../versions/:id/pdf?visit=<key>` (preview, DRAFT watermark).
- Page `app/site360/SourceDocs.tsx`: schedule grid (visits × assessments, tick to include), assessment list with field
  editor, visit editor, "Preview worksheet". Library of common assessments (vital signs, ECG, labs, consent,
  eligibility, medical history, physical exam, concomitant medications, adverse events, IP dispensing) to add with
  their usual fields.

## 68b: PI approval, worksheets and ISF filing
- `site360_vp_approve(version, proof)`: the study's PI only, password re-check, validation passes, previous approved
  version → retired. `visit_plan_isf_filings` (append-only): version, visit key, ISF record id, file hash, who, when.
- API: `POST .../versions/:id/approve`, `GET .../versions/:id/pdf` (all visits, one pack, or one visit),
  `POST .../versions/:id/file-to-isf` (one ISF record per visit; a later approved version files as a new ISF version
  of the same record).
- Page: Approve (PI, password), version history, Download pack, File to ISF with result per visit.

## 68c: AI first draft
- SQL: `isf_ai_settings.source_documents boolean default false` with its audited setter; `visit_plan_ai_drafts`
  (append-only log).
- `lib/api/sourceDocsAi.ts`: reads the protocol's ISF page text (falls back to the PDF), optional sample CRF; one
  structured call returns visits, assessments, fields, page refs and "not sure" items; the same validator as manual
  drafts; creates a draft version. Prompt `srcdoc-v1`. Usage to `trinity_usage` (internal only).
- Page: "Draft with AI" (only when the switch is on), choose protocol and CRF from the ISF, progress, the "not sure"
  list, AI labels on each item.
- Evals: 5 public protocols from `Desktop/tmf360-ai-corpus/ctgov` with hand-made reference schedules (owner or a
  coordinator signs the references off); measure visits found, day/window right, assessments right. Target before the
  switch goes on for a client: visits ≥ 90% found, windows ≥ 85% right, no invented visit without a page ref.
  SOP-009 entry: context of use = drafting only; risk medium; control = person edits, PI approves.

## Tests
- Integration (DEV): 401 signed out; other org and other site can't read or write; Auditor can't write; only the PI
  approves; approved content frozen (direct update refused); one draft and one approved per plan; stale row_version
  refused; client timestamps ignored; ISF filing creates the record in the right placeholder; AI off → 403; AI output
  validated, page refs kept, nothing approved by AI (scripted model, no API spend).
- Unit: content validator; PDF builder (pages, fields, footer).
- E2E: `tests/e2e/site360-source-docs.mjs` (build → preview → PI approves → file to ISF → worksheet in ISF).

## 68a + 68b result (2026-12-06)
- Migration `20270124000001_part68ab_source_documents.sql` applied on DEV and checked (3 tables, RLS select by org,
  no direct writes, guard triggers that also bind the service role, 8 `site360_vp_*` functions). Not on PROD yet.
- Code: `lib/site360/sourceDocs.ts` (content schema, library of 16 assessments), `lib/site360/sourceDocPdf.ts`
  (worksheets), `lib/api/sourceDocs.ts`, 7 routes under `app/api/v1/site360/source-docs/`, `app/site360/SourceDocs.tsx`,
  menu item in `app/site360/page.tsx`.
- Results: unit 288/288 (9 new); integration `site360-source-docs` 14/14 on DEV; e2e `site360-source-docs.mjs` 15/15
  (screenshots `test-screenshots/e2e-p68-*.png`); build and `scripts/pre-commit-check.sh` pass.
- Plans, versions, filings and filed ISF records made by tests stay on DEV as evidence (they can't be deleted).

## 68c result (2026-12-06, built on DEV; evaluation not run yet)
- Migration `20270124000002_part68c_source_docs_ai.sql` applied on DEV and checked: `isf_ai_settings.source_documents`
  (off) + `isf_set_source_docs_ai` (PI / ISF owner roles, reason, `isf_audit_trail`); `visit_plan_ai_drafts` (server
  writes only, append-only guard that binds the service role); `site360_vp_ai_draft` (content taken from the server's
  log row, caller's own draft, once, within 30 minutes); `trinity_usage.kind` + `source_docs`. Not on PROD yet.
- `lib/api/sourceDocsAi.ts`: prompt `srcdoc-v1`, structured output, effort medium, up to 64000 output tokens. The
  model reads the protocol's ISF page text (Approved records, Part 67) with the sample CRF text added when both exist;
  otherwise the protocol PDF (30 MB maximum). Code gives keys, links visits to assessments by name, applies limits,
  turns a one-option choice into text, drops impossible page numbers and lists everything it removed in the "to check"
  list. Refused before any model call: role, other organisation, switch off, a draft already open, 10 AI drafts per
  site per day, the organisation's monthly AI limit. Route `POST /api/v1/site360/source-docs/ai-draft` (300 s).
- `lib/api/ai.ts`: the shared runner now returns token usage and takes an optional effort (default unchanged: low).
- Page: "Draft with AI" on the start card and in the action bar (switch on, no open draft), with protocol and CRF
  choice, elapsed time, and a notice of what to check. ISF Settings has the third AI switch. Versions list shows
  "drafted by AI". SOP-009 §2.1 has the register row and the release gate.
- Results: unit 293/293 (5 new); integration `site360-source-docs-ai` 10/10 with a scripted model (no API spend) and
  9 related AI / ISF / source-docs files 114/114; e2e `site360-source-docs.mjs` 18/18.
- Still to do before a client switches it on: the evaluation below (5 public protocols, references signed off by the
  owner or a coordinator; it spends API credits, so it needs the owner's OK), and a measured run time. If a typical
  protocol takes more than about 4 minutes, lower the effort or move the call to a background job.

## Not in Part 68 (parked)
- Filling worksheets on screen (eSource), writing to EDC/eSource/CTMS, amendments compare, visit calendar and
  visit-day checklist (64c, reuses this model), sharing a plan across sites (copy instead).

## What changes in the system and the impact
- New: Source documents page in the Site360 study menu, 3 tables + 1 log table, 1 new AI switch (off by default).
- Unchanged: TMF360, Trinity, ISF filing rules, Participant360.
- Impact: a site goes from protocol to approved, filed source worksheets in an afternoon instead of days, with the
  PI approval and ISF record an inspector expects.
