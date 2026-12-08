# ISF rebuild plan (CDISC ISF Reference Model v1.0)

Status: **Draft 2026-10-27, decisions made by Claude at the owner's request ("take what's best for the site").
Nothing built yet.** Reference pack: `docs/isf/` (read `docs/isf/CLAUDE.md` first).

## Scope rule (owner, 2026-10-27)

Change the ISF only. Allowed: `app/site360/ISF/**`, tables named `isf_*`, routes under `/api/v1/isf/**`,
tests and scripts named `isf-*`, docs in `docs/isf/`. Not allowed: any other Site360 page or table, TMF360,
Sign360, Participant360, shared code or shared tables. The ISF reads only `sites` (its own site's identity) and the
shared `organizations`/`studies`/`user_roles`/`study_members`; no other Site360 table. Existing shared functions and
helpers are only called, never changed (`site360_can_access_study`, `jwt_email`, `isf_config_admin`, lib/api auth/HTTP,
password check `passwordMatches`).

## Where we start

- Live page: one 1,715-line file with 14 panels and a made-up 4-zone / 37-artifact list typed into the code.
- 24 direct browser writes to `isf_*` tables.
- PROD data: 2 `isf_documents` (old zone 5), 1 site, 0 index settings, 0 queries. Moving them is trivial.

## Decisions

| # | Decision | Why |
|---|---|---|
| ISF-D01 | One ISF per study per site. A site with 10 studies has 10 ISFs. The first screen lists the site's studies; a one-study user goes straight in. | ISF RM; owner confirmed. |
| ISF-D02 | Fully separate from TMF360. No exchange, no shared tables. The RM's TMF mapping (column K) is stored as reference text only and is unused. | Owner. Column K costs nothing and keeps the standard complete. |
| ISF-D03 | The RM is loaded as versioned reference data (`isf_rm_*`) by a script that reads the Excel, never typed into code. Names trimmed, stable subartifact IDs `ISF_05.02.01-03`. | ISF pack rules 1–4; RM v2 expected 2027. |
| ISF-D04 | **Placeholders** = one ISF Index item per subartifact (400) created when the study's ISF is started. States: Expected, Filed, Not Applicable, Provided by Sponsor. | ISF pack §2 rule 5; User Guide §3.3. |
| ISF-D05 | Not Applicable can be set on an artifact (applies to all its subartifacts, one rationale) or a single subartifact. Needs a rationale and an approver who is **not the proposer**, approved with a password re-check. NA items stay visible, greyed. | Plan Template §8.1. |
| ISF-D06 | **Repeating records:** a placeholder holds many records. The site may set an expected count ("3 sub-investigator CVs"); it shows "1 of 3" and stays incomplete until met. Each record can carry a label (person, visit, participant ID). | Honest completeness without reading Site360 staff/visit tables. |
| ISF-D07 | Core shown by default (284); a "Show Recommended" switch shows all 400. | Keeps the tree usable for small sites. |
| ISF-D08 | Completeness = Filed Core placeholders (count met) ÷ applicable Core placeholders. NA and Provided by Sponsor don't count. Recommended shown separately. | ISF RM Core definition. |
| ISF-D09 | Records are stored once under an ID; every version is a new file row with a server-computed hash; nothing is overwritten. Position (subartifact) is data, so a misfiled record is moved, logged, file untouched. | ISF pack rule 4. |
| ISF-D10 | File names generated in the RM format `StudyID_SiteID_ISF_NN.NN.NN_Subartifact_vN_YYYY-MM-DD.ext`; the original name is kept too. | User Guide §3.1. |
| ISF-D11 | Electronic records plus an optional "paper original location" field. | Many sites are hybrid; small cost. |
| ISF-D12 | All writes go through `/api/v1/isf/*` routes or ISF database functions. No browser writes to `isf_*`. Server timestamps, soft delete only, every change in the hash-chained `isf_audit_trail`. | Project rules 9–10; GxP rules. |
| ISF-D13 | ISF owns its signature records (`isf_signature_events`) and password re-check proofs (`isf_reauth_proofs`). It does not use TMF360's tables. | Isolation. |
| ISF-D14 | Roles (existing `user_roles` values): **PI** (`PI`/`Investigator`) and **ISF owner** (`Site Coordinator`) manage the index, approve NA and QC; **site staff** file and edit drafts; `System Administrator` manages settings. Monitors and inspectors get read-only access later through an inspector link, not an account. | Plan §4–6; matches today's checks. |
| ISF-D15 | Restricted zones: `ISF_03.02` (signed consent, participant data) and `ISF_13.04` (unblinding) are visible only to roles named per study (default PI + ISF owner). | Plan §8.3–8.4. |
| ISF-D16 | Version 1 strictness: built to the same GxP rules as TMF360, but not called "validated" until a validation run is done. | Pack open decision 2. |
| ISF-D17 | Panels cut from 14 to 8: **Dashboard** (health, KPIs, expiries), **ISF Index** (the tree: placeholders + filing), **Records** (flat list + search), **Reviews** (QC + NA approvals), **Queries**, **Audit trail**, **Archived**, **Settings** (site details, restricted roles, ISF Plan later). Gap, Readiness, Quality and Report fold into Dashboard; Auditor folds into Reviews. Tickets leaves the menu (data kept, read-only). | Remove overlap; every panel reads the index. |
| ISF-D18 | Look: keep Site360's colours (orange/navy `C` tokens), use TMF360's layout ideas (tree left, records right, full-screen viewer). **Superseded 2026-11-27:** the ISF moves to the Trial360 OS design (`docs/design-system.md`) like the rest of Site360 (owner 2026-11-23, ISF-D36); the layout ideas stay. | Fits Site360; proven layout. |
| ISF-D19 | The 2 PROD documents are moved to their correct new subartifacts by migration, with an audit entry each. `isf_artifact_config` (0 rows on PROD) is retired: no new writes, kept read-only. | No hard deletes. |
| ISF-D20 | No fixed date. Each phase is released when it passes tests. | Owner. |

## Phases

Each phase: SQL on DEV first → build → tests (unit, integration on DEV, e2e) → local commit → owner says push → PROD SQL → push.

1. **Reference model + ISF Index.** `scripts/isf-rm-seed.mjs` (Excel → SQL), tables `isf_rm_versions/zones/sections/artifacts/subartifacts`, `isf_index_items`, functions `isf_start_index`, `isf_set_item_state`, `isf_propose_na`, `isf_approve_na`, `isf_set_expected_count`. Check: 14/71/123/400 rows, 284 Core.
2. **Filing tree.** `isf_documents` gains `subartifact_id`, `record_label`, `paper_location`, `received_date`; new `isf_document_versions`. Upload, new version, move, archive, restore through `/api/v1/isf/*`. The new tree UI and file names. Move the 2 PROD documents.
3. **Live ISF.** Completeness, per-zone health with reasons, expiry warnings (60/30 days), timeliness KPI (filed within 5 business days of receipt), protocol amendment checklist + NA reassessment.
4. **AI filing suggestions.** ISF-owned route and settings (`isf_ai_settings`, off until the site switches it on), suggestions from the 400 subartifact names + the User Guide §3.2 decision tree. The user always confirms. Bulk drop.
5. **Controls.** Restricted zones, training-before-access (Plan §6), periodic access review reminder (Plan §7.2).
6. **Inspection + close-out.** Inspector link (read-only, time-limited, logged), ISF Index report (PDF/Excel with NA rationales and approvers), close-out checklist, ZIP export in the ISF tree with counts and checksums, legal hold.
7. **ISF Plan form** from the Plan Template, with versions and PI signature.

Later ideas: phone scan into a placeholder, certified copies of paper originals, email-in.

## Progress

- **Phase 1 built on DEV 2026-10-27** (local commit, not pushed). Migrations `20261216000001_isf_index.sql` (schema +
  functions) and `20261216000002_isf_rm_v1_seed.sql` (generated by `node scripts/isf-rm-seed.mjs`; data file
  `docs/isf/data/isf-rm-v1.0.json`). Routes `GET/POST /api/v1/isf/index`, `POST /api/v1/isf/index/:indexId/items`
  (actions expected_count, provided_by_sponsor, propose_na, decide_na, make_applicable, start_reassessment,
  confirm_na). Tests: `tests/unit/isf-rm.test.ts`, `tests/integration/isf-index.test.ts`. No UI yet (Phase 2).
- **Phase 2 built on DEV 2026-10-27** (local commits d3407ec, a084907). Migration `20261216000003_isf_records.sql`:
  isf_documents read-only by study (the old org-wide "ALL" policy is gone), `isf_document_versions` (append-only),
  `isf_upload_receipts` (service only), functions add_record / add_version / update / move / review / comment /
  archive / restore. Routes `/api/v1/isf/uploads`, `/records`, `/records/:id`. New page split into `page.tsx`,
  `ui.tsx`, `IndexPanel.tsx`, `RecordDialog.tsx`, `Panels.tsx` (git path is lowercase `app/site360/isf/`).
  Tests: integration `isf-records` 19, e2e `tests/e2e/isf-index.mjs` (coordinator + PI, 12 checks).
- **Phase 3 built on DEV 2026-10-27** (local commit). Migration `20261216000004_isf_queries.sql`: isf_queries read-only
  by study (the org-wide "ALL" policy is gone), functions isf_add_query / isf_resolve_query (answer required) /
  isf_reopen_query; routes `/api/v1/isf/queries`, `/queries/:id`. `app/site360/isf/health.ts` (pure, unit-tested):
  placeholder states, expiry (expired / 30 / 60 days), timeliness = received -> filed within 5 business days (ISF Plan 9;
  Mon-Fri, holidays unknown), zone issues + score (Core completeness minus PENALTY points), protocol amendment
  checklist (follow-ups by artifact, on/after the amendment; reassessment from the audit trail). New Dashboard
  (`DashboardPanel.tsx`). The folder is now lowercase `isf` on disk too. Demo seed builds an ISF Index.
  Tests: unit `isf-health` 7, integration ISF 61, e2e `isf-index` 12 + `isf-health` 10.
- **Phase 4 built on DEV 2026-10-28** (local commit). Migration `20261216000005_isf_ai.sql`: `isf_ai_settings` (one
  switch per site, off by default; `isf_set_ai_setting`, PI/ISF owner, audited), `isf_ai_suggestions` (model, prompt
  version `isf-file-v1`, outcome, confidence, evidence; append-only, the decision is set once inside `isf_add_record`:
  accepted / changed, chosen placeholder, override reason). Fix 6 rules reused (lib/ai-thresholds.ts): >= 70%
  pre-selected, 20-69% offered, below a note; filing against "not a trial record" or a hidden weak guess needs a reason
  (10+ characters). `_lib/ai.ts` reuses the shared model runner and file reading (lib/api/ai.ts), prompt includes the
  User Guide 3.2 zone decision tree and only placeholders that apply. Routes `/api/v1/isf/suggestions`,
  `/api/v1/isf/ai-settings`. UI: File records dialog (1-50 files, upload + hash on add, AI suggestions, per-row checks)
  and the Settings switch with a privacy notice. Tests: integration `isf-ai` 8 (stubbed model), e2e `isf-ai` 11 with the
  real model (IRB approval letter -> ISF_05.02.01-02 Ethics Approval 88%; a grammar lesson -> not a trial record).
- Phases 1-4 released to PROD 2026-10-28 (0b90fa1).
- **Phase 5 built on DEV 2026-10-28** (local commit). Migration `20261216000006_isf_controls.sql`:
  `isf_can_access_study` (the ISF's own check: active roles and active, unexpired study memberships only; a user whose
  organisation role is switched off has no access) replaces `site360_can_access_study` in every ISF policy and function.
  `isf_restricted_sections` (ISF_03.02 and ISF_13.04 restricted to PI / Investigator / Site Coordinator for every ISF, set
  at start and back-filled; changed by the PI or ISF owner with a reason, who must keep their own role): records,
  versions, files, queries, AI suggestions and audit entries in a restricted section are hidden from other roles;
  placeholders stay visible. Training before filing (ISF Plan 6): `isf_training_records` (withdraw only, never edit),
  `training_required` switch per ISF (off by default; the person switching it on must be trained). Access review (ISF
  Plan 7.2): `isf_access_reviews` (append-only snapshot of everyone with access + notes), interval 1-24 months
  (default 6). Storage: ISF files readable only by people who can see the record; uploads only to the user's own
  staging folder (fixes the org-wide `can_access_isf_file` read). Route `/api/v1/isf/index/:id/controls` (GET + 6
  actions). UI: Settings gains restricted sections, training, people with access and the access review
  (`AccessPanel.tsx`); a lock and a note in the ISF Index on restricted sections; a Dashboard notice when the access
  review is due within 14 days or overdue. `scripts/isf-iq-check.sql`: ISF installation check (10 rows, Phases 1-5).
  Tests: integration `isf-controls` 14 (ISF 83 in all), e2e `isf-controls` 13; `isf-index`, `isf-health`, `isf-ai` still pass.
- Release of Phase 5: run migration 20261216000006 on PROD (dry run first), push, run `scripts/isf-iq-check.sql` on PROD.

- **Phase 6 split (2026-11-05)** into 6a, 6b and 6c so each is released when it passes:
  - **6a ISF Index report: built 2026-11-05** (no SQL). `GET /api/v1/isf/index/:id/report` returns Excel with three sheets:
    Summary (study, site, RM version, Core completeness, placeholder tally), ISF Index (every placeholder: Core or
    Recommended, state, expected count and filed count, N/A rationale with proposer and approver) and Records (version,
    file name, SHA-256, dates, approver, archive reason). Placeholder state comes from `health.ts` `placeholderState`, so
    the report and the screen agree. It is read as the user, so restricted sections show only what the reader may see.
    Each download writes "ISF Index report exported" to `isf_audit_trail` (a failed audit fails the request). UI: an
    "ISF Index report" button in the ISF Index header. Test: `tests/integration/isf-report.test.ts`.
  - **6b Close-out, legal hold, ZIP export (planned).**
    - ISF-D21: `isf_closeout_checks` holds the standard close-out list (all Core applicable placeholders filed or N/A,
      no open queries, no Draft or Under Review records, IP accountability and final reports filed, final monitoring
      visit, record retention arranged). Automatic checks are computed; manual ones are ticked with a note.
    - ISF-D22: closing the ISF (`isf_close_index`) needs every check done and the PI's signature (password re-check →
      `isf_reauth_proofs` → `isf_signature_events`). A closed ISF is read-only (guard triggers on `isf_documents`,
      `isf_index_items` and `isf_queries`). Reopening needs a reason and a signature, and goes back to open.
    - ISF-D23: `isf_legal_holds` (reason, placed and released by, server times; release needs a signature). An active
      hold blocks archiving records and closing the ISF. No row is ever deleted.
    - ISF-D24: ZIP export as `isf_export_jobs`, built in the background into `<site>/<study>/exports/` in the
      `isf-documents` bucket. The ZIP follows the ISF tree (zone / section / artifact / subartifact) with the RM file
      names, plus `manifest.json` (SHA-256 per file, counts), the ISF Index report and the ISF audit trail. Downloads
      are short-lived signed links, each one audited. The size limit follows `STORAGE_UPLOAD_LIMIT_MB`, the same as
      TMF360 (Fix 11).
  - **6c Inspector link (planned).** Full plan: `docs/isf/phase6c-plan.md` (draft 2026-11-27, ISF-D25 to ISF-D36;
    ISF-D26 amended, ISF-D36 moves new ISF screens to the Trial360 OS design).
    - ISF-D25: the ISF's own `isf_inspection_sessions` (TMF360's tables are not used): secret link plus access code,
      both stored as SHA-256 only, time-limited, revocable, locked after 10 failed codes. Scope is the whole ISF or
      chosen zones; restricted sections are excluded unless the PI includes them with a reason.
    - ISF-D26: read-only inspector routes `/api/v1/isf/inspect/*` check the session on every call. Every view and
      download is logged in `isf_audit_trail`. Portal page at `/site360/isf/inspect` (no account).

## Still to do (later phases)

- Restricted sections hide records from other roles, so for them the Dashboard counts those placeholders as still
  expected (the tree says so on the section). Acceptable for now; revisit if sites restrict more sections.
- The old `can_access_isf_file` function is no longer used by any policy; left in place (no drops of GxP objects).
- `isf_artifact_config` and its old Configuration panel are retired (no UI writes it any more); the table stays.

## Found while building

- `site360_can_access_study` (a Site360 function, not changed) admits `Site Coordinator` and `PI` by role, but a user
  whose role is `Investigator` only through a `study_members` row, and it doesn't check `user_roles.is_active`.
  The ISF keeps working with it; flagged to the owner rather than changed (scope rule).

## Open for the owner

- Root `CLAUDE.md` pointer to `docs/isf/` (SETUP.md step 2): added 2026-10-27 (docs only).
