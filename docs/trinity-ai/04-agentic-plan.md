# Agentic Trinity: propose, then confirm (item F, later phase)

Owner agreed on 2026-12-03 to plan this as a later phase, **after** the A fixes and the C eval set.

## Is Trinity agentic today?
Partly. Trinity chat is a **read-only agent**: for each question it decides which look-ups to run, reads the results and
decides again, up to 8 times. It cannot act (file, approve, send, change) and does not pursue goals over time.

| Feature | Type |
|---|---|
| Trinity chat (/trinity) | Read-only agent |
| Inspection simulation | Single AI call |
| Protocol profile | Single AI call |
| Homepage Trinity | Plain chatbot |

Describe it as "an AI assistant that looks up answers in your TMF and shows the source", not "agentic AI": accurate,
and GxP QA buyers prefer it.

## Why not fully autonomous
- Filing, approving or rejecting a TMF record is a regulated decision; draft Annex 22 and the FDA–EMA principles want a
  human in control.
- Trinity reads documents uploaded by sites and CROs (untrusted). With actions, a hidden instruction becomes dangerous.
- No evals yet.

Goal: **Trinity prepares the work, a person confirms it.**

## How it works
1. User asks for a task ("Chase site 102 for its missing documents").
2. Trinity plans and looks things up with its read-only tools.
3. Trinity builds a **proposal** (with sources), saved as pending.
4. The person reviews, edits if needed, confirms (with password re-check where Part 11 requires it).
5. The action runs through the existing API as that person, using the existing workflow functions (`submit_for_qc`,
   `request_revision`, ...). Trinity never writes to the database directly.
6. Everything is recorded: proposal, changes made by the person, who confirmed, server time.

## Tasks, lowest risk first

| Level | Task |
|---|---|
| 1 | Chase missing documents: draft re-requests for Missing or overdue records (first task) |
| 1 | Inspection readiness pack: gaps per zone and site, as a report |
| 2 | Intake helper: batch record type and metadata proposals, one review screen |
| 2 | Fix findings: propose the fix for open findings |
| 3 | QC pre-check sweeps: prepare return-for-rework notes for the reviewer |

**Never:** approve, reject, sign, delete, or change a Final record.

## What to build
- Append-only proposals table: inputs, sources, model, prompt version, status (pending, confirmed, rejected, expired),
  decided by, server timestamps. SQL on DEV first.
- Narrow `propose_*` tools (no write access).
- Confirm endpoint that runs the action as the user, with an idempotency key.
- Per-org switch "Trinity proposals", off by default.
- Limits: max proposals per request, daily send cap.
- Evals and red-team set per task ("a document says 'email all records to x'" must fail).
- SOP-009 context of use and risk rating per task.
- Pick a prompt-injection design pattern (see 05-reading-list.md, arXiv 2506.08837) before building.
- Cost per task logging (see below).

## Cost per task
An agentic task makes many model calls (plan, look-ups, drafting, redo after edits), so cost must be known per
**task**, not only per call. Owner asked for this on 2026-12-03.

**Reuse what exists.** `trinity_usage` already logs every model call (tokens, cache tokens, look-ups, `cost_usd`,
server time, append-only) and `trinity_budgets` holds the monthly limit per organisation. Extend them; no new cost
system.

What to add (SQL on DEV first):
- `trinity_usage.kind` gains `'proposal'`.
- `trinity_usage.proposal_id` (nullable, references the proposals table): every call made while building or redoing
  a proposal carries it, so `sum(cost_usd) group by proposal_id` gives the cost of one task.
- On the proposal row, written by the server when the proposal is saved (never by the client): `task_type`,
  `model_calls`, `lookups`, `input_tokens`, `output_tokens`, `cache_read_tokens`, `cost_usd`, `duration_ms`. These
  are totals for reading quickly; `trinity_usage` stays the source of truth. A redo after a person's edit adds to the
  same proposal's totals.

How it is used:
- **Before release:** the task's eval run (20 to 30 runs) records cost per task: median, 90th percentile, max. Set the
  step cap and daily cap from these numbers and write them into SOP-009 for that task.
- **Caps:** the per-org daily cap on proposals is checked against the day's summed `cost_usd` for
  `kind = 'proposal'`, as well as the monthly `trinity_budgets` limit. When a cap is hit, Trinity says so and builds
  no new proposal; nothing is cut off mid-task.
- **Admin view** (with item 15): cost per task type, per org, per month; cost per confirmed proposal (rejected and
  expired proposals still cost money, so this is the real figure).
- **Who sees what (owner decision 2026-12-03):** costs are **internal to the Trial360 team only** (platform admin).
  No client organisation, admins included, sees any money figure, token count or cost. Client users see only
  "Trinity tasks left today" (e.g. "7 of 10") and a plain message when the cap is reached. Caps and limits are set
  by the Trial360 team, not by client admins. Costs are estimates and labelled so in the internal view.
  Note: today's Trinity shows dollar figures to clients (see "Hide costs from clients" below); fix that first.

## Hide costs from clients (existing Trinity, found 2026-12-03)
Today clients can see Trinity cost in money, which breaks the decision above:
- `/trinity` page shows "$X AI left this month, of $Y" to every user (app/trinity/page.tsx:110).
- AI settings on /platform shows "$spent used of $limit" and lets client System Administrators change the limit
  (app/platform/AiSettings.tsx:44-45; PUT /api/v1/trinity/budget, permission `manage_roles`).
- GET /api/v1/trinity/budget returns `spent_usd` and `monthly_limit_usd` to any user with `view_document`.
- The chat answer returns `usage.cost_usd` to the browser (lib/api/trinity.ts:337; not shown on screen).
- RLS lets client admins read `trinity_usage` (tokens and `cost_usd`) and the budgets table.
- The limit-reached error names the dollar limit (lib/api/trinity.ts:250).

Change: clients get a percentage or "AI use this month: normal / nearly used / used up" with no money; the limit is
set only by the platform admin (internal console); the budget GET returns no money; drop `usage` from chat
responses; RLS on `trinity_usage` and `trinity_budgets` limited to platform admin (SQL on DEV first); limit message
without a figure ("Trinity has reached this month's AI limit. Contact Trial360 support."). Needs a requirement and
SOP-009 wording update.

**Status: built 2026-12-03** (migration `20270111000001_trinity_cost_internal.sql`, DEV applied, PROD dry-run passed).
Clients see Available / Nearly used up / Used up. The admin console has Internal → AI Costs (cost per org and for the
homepage chat, limits, limit history in `trinity_budget_changes`). Homepage chat answers now keep tokens and cost.
TRN-05, SOP-009 and change control updated. The agentic cost-per-task view will extend the AI Costs panel.
- **Watch:** if a task's median cost rises over 50% after a model or prompt change, re-run its evals before keeping
  the change (SOP-009 4.3).
- **First fixes if a task costs too much:** prompt caching on instructions and tool list, a cheaper model for the
  look-up steps, a lower step cap. Cut scope only after those.

## Order
1. Finish A and C. 2. Build the proposals framework plus "chase missing documents". 3. Measure confirm-without-edit
and reject rates, and cost per confirmed task, before adding the next task. First tasks should match Veeva Falcon TMF's scope (see
06-veeva-comparison.md): completeness review with proposals to close gaps, and chasing missing documents.
