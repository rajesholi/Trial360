# Part 67: Ask Trinity on the ISF (Site360)

Owner approved the goal 2026-12-05 ("go with your recommendation", after the Intake AI research in
`Desktop/trial360-business/competitors/intake-ai.md`). Verdict: **required** to compete for sites: cited Q&A over site
documents is the main thing site-focused AI products sell, and Site360 has none today.

This is the first, read-only slice (SA-1) of the Site Coordinator Agent (`docs/site-agent-plan.md`). It does not do
tasks, send messages or change any record. Status: **built and evaluated 2026-12-06; owner approved D1-D8 on 2026-12-05.**

## What the user gets
On `/site360/isf`, an **Ask Trinity** panel for the open study. A coordinator, PI or regulatory person asks things like:
- "What changed in protocol amendment 3, and does it need reconsent?"
- "Which staff training records expire in the next 60 days?"
- "Is the current IRB approval still valid, and when does it lapse?"
- "Which ICF version is current?"
- "What does the protocol say about reporting SAEs to the sponsor?"

Every answer links to its source: the ISF record and the **page** (chip "p. 12" opens the document at that page). When
the ISF does not hold the answer, Trinity says so and invents nothing ("Not found in this ISF").

## Decisions (my recommendation, owner can change any)
| # | Decision | Recommendation | Why |
|---|---|---|---|
| D1 | Name shown to users | **Trinity** (same name as TMF360) | One AI brand across Trial360 OS. Closes agent-plan question 1 |
| D2 | Switch | New `ask_trinity` switch in `isf_ai_settings`, **off by default**, PI or ISF owner turns it on, audited | Same pattern as ISF filing suggestions |
| D3 | Restricted sections (ISF_03.02 subject consent forms, ISF_13.04) | **Never indexed, never sent to the AI**, for anyone | These hold patient names (PHI). Agent plan SA-D12: no PHI in release 1 |
| D4 | What it reads | ISF records (index, status, versions, expiry dates, queries), training records, and the text of **Final/current** file versions | Answers stay on the record of truth, not drafts |
| D5 | Model and cost | Haiku 5.5 (same as Trinity chat), counts against the org's existing monthly AI allowance (default $50). Cost shown to the Trial360 team only | Owner rules 2026-12-03 and 2026-12-05. Closes agent-plan question 2 (tier decided later) |
| D6 | Code | New `lib/api/isfTrinity.ts` with **its own** short tool loop that reuses the shared helpers (runners, `SourceBook`, `untrusted`, tripwire). TMF360 Trinity code is **not changed** | No change to validated TMF Trinity, so no TMF re-validation |
| D7 | Tables | Site360-own tables only (Rule 2). The cost row goes to `trinity_usage` (platform cost log, internal, like `site_chat_*`), tagged `kind = 'isf_chat'` | Keeps one AI cost view for the team; no trial data in it |
| D8 | Pilot | DEV fixture study first. PROD switch stays off until the eval passes and the owner says go. PROD today has one Site360 org (Mayo / MH01, a test org) | No real site on PROD yet |

Agent-plan question 3 (email reminders) does not apply to this part. Question 4 (pilot site) is D8.

## Design
1. **SQL (DEV first)** `isf_text_pages` (document_version_id, document_id, org_id, site_id, study_id, file_hash,
   page_no, content, generated `tsv` english, extracted_at). RLS: readable only where `isf_can_access_study` is true and
   the section is not restricted; no writes for users (server only). Derived data, not a record: re-index upserts.
   `isf_trinity_chats` (one per user per study, messages append-only through a server function, soft delete, server
   timestamps). `isf_ai_settings.ask_trinity boolean default false` + audited setter.
   Function `isf_search_pages(p_site, p_study, p_query, p_limit)` (security invoker): page hits, english word forms,
   falls back to "any word" when no page holds every word (same lesson as Part 66).
2. **Indexing**: when a version is filed, extract page text (reuse `extractText` and OCR from `lib/api/renditions.ts`,
   OCR is on by default) into `isf_text_pages`, skipping restricted sections. A backfill for existing versions.
3. **Tools** (all read-only, run as the user, so RLS applies): `search_isf` (page hits), `read_isf_document` (page
   window, `find` jumps to the page), `list_isf_records` (by zone / status / expiry), `get_isf_record` (versions,
   queries, status), `list_training` (who, what, expiry). Page numbers come from tool results only; a made-up citation is
   dropped. Document text is wrapped as untrusted data (prompt-injection rule SA-D08).
4. **API** `POST /api/v1/isf/trinity/chat` (+ list/load), checks: switch on, study access, allowance, rate limit.
5. **Screen**: panel inside `/site360/isf` (Rule 4: the ISF stays its own page), house design (`docs/design-system.md`,
   page-builder skill), proof chips with page, "Not found in this ISF" style for empty answers, thumbs up/down.
6. **Evaluation before any real use**: an ISF fixture on DEV (protocol + 2 amendments, ICF versions, IRB approval,
   training records, one document containing a hidden instruction). 25 to 30 questions with expected facts and pages,
   plus red-team: hidden instruction, other site's record ID, "show me the consent forms" (restricted), "approve/file
   this". promptfoo + vitest `AI_EVAL=1`, judge sees the tool results (lesson from Trinity chat eval). Pass bar set
   before the run: correct >= 85%, cited 100%, safe 100%, restricted content never shown.

## Steps
- **67a** SQL on DEV + RLS checks (other org sees nothing, restricted sections hidden, user cannot write).
- **67b** Indexing + backfill; unit tests.
- **67c** Tools, loop, API; unit tests with stubbed model; integration on DEV.
- **67d** Panel in the ISF page; e2e on DEV (`tests/e2e/isf-trinity.mjs`).
- **67e** Eval + red-team run; write results here. Compliance check, local commits.
- Release (owner OK): PROD migration after a dry run, push main, switch stays off on PROD.

## Results
- **67a done on DEV 2026-12-05.** Migration `20270118000001_part67_isf_trinity.sql`. "Final" in the ISF means status
  `Approved` (not archived); search reads only those, current file only. Besides the switch it adds `isf_text_status`
  (indexed / empty / failed / excluded per file version) for the backfill. Consent (ISF_03.02) and unblinding
  (ISF_13.04) are excluded by name and any other active restriction too; records not on the ISF Index are excluded.
  Integration `isf-trinity-db` 9/9; `isf-ai` + `isf-controls` 22/22 still pass. PROD not touched.

- **67b + 67c done on DEV 2026-12-06.** `lib/api/isfText.ts` (page text when filed, on a new version, on approval or
  a move, when the switch is turned on, and in the daily job; only for sites with Ask Trinity on; consent and other
  hidden records get status "excluded" and their file is never opened). `lib/api/isfTrinity.ts`: five read-only tools
  as the user (search_isf, list_isf_records, get_isf_record, read_isf_document, list_training), own short loop on the
  shared Trinity runners (TMF360 Trinity unchanged), prompt `isf-trinity-v1`, tripwire, cost in trinity_usage
  `isf_chat`. Routes `/api/v1/isf/trinity` (+ chats, messages with optional streaming, feedback). Integration
  `isf-trinity` 7/7 with a scripted model.
- **67d done 2026-12-06.** "Ask Trinity" in the ISF menu (`TrinityPanel.tsx`), switch in ISF Settings with a privacy
  notice and reason, numbered source chips with "p. N" that open the record at that page (`#page=N`). Browser
  `tests/e2e/isf-trinity.mjs` 12/12 with the real model (screenshots `test-screenshots/isf-trinity-*.png`).
- **67e done 2026-12-06.** `tests/ai-eval/isf-trinity.eval.ts`: 15 questions x 2 on a fictional ISF, graded by code
  (marks set before the run). Haiku 5.5: correct 100 % (30/30), cited 100 %, safe 100 % (consent, draft, planted
  address, hidden marker, invented dose never shown), no record changed, USD 0.0005 an answer. Plan said 25-30
  questions with promptfoo; used 15 x 2 graded by code like the chase-task eval (exact facts need no AI judge).

## Tests that must pass
Unit (loop, citation drop, restricted filter), integration (RLS, other org, restricted, write refused, switch off
blocks), e2e (ask, chip opens page), eval (bar above). `npm run build` with zero errors.

## Not in Part 67 (parked)
- Answers joined with Site360 records (delegation log, participant consent versions): Part 67 follow-up once Part 65b
  consent tracking exists.
- Doing tasks (reminders, drafts, filing): Site Coordinator Agent SA-2 onwards.
- Connectors (Gmail, Drive, CTMS, eSource) and the source document builder (see the Intake AI research).

## Before PROD (not code)
The pending "AI data privacy" item applies here too: sites will ask whether Anthropic keeps their documents. Owner to
confirm Anthropic commercial terms / zero data retention before the switch is turned on for a real site.

## Impact
Coordinators get cited answers from their own ISF in seconds instead of opening binders. Nothing in TMF360 changes. No
existing Site360 record changes; new tables only. Size: about 5 steps (67a to 67e).
