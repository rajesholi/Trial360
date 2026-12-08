# Site Coordinator Agent — plan (Site360)

**Status: DEFERRED.** Planned 2026-10-28; the owner will schedule the build later. Nothing in this plan is built.
Do not start until the prerequisites below are done and the owner approves the open questions.

## Goal
An agentic AI for the research site that works like a careful study coordinator: it watches the site's records, plans
multi-step work toward a goal, does low-risk work itself, prepares regulated work for a person to approve, and never
signs or submits anything. It must be inspection-safe by design: every action traces to a named person who owns it.

## Scope rule
- Site360 and ISF data only (`sites`, `site_*`, `staff_*`, `ip_*`, `ae_reports`, `protocol_deviations`,
  `monitoring_*`, `payment_milestones`, `site_tasks`, `isf_*`). Never reads or writes TMF360 tables (Rule 2).
- No patient-chart reading, eligibility screening or PHI in the first release (see SA-D12).

## Prerequisites (build order)
1. ISF Phase 4 (AI filing suggestions) finished — the agent reuses its filing logic and AI switch pattern.
2. Site360 dashboard rebuilt (roadmap item 15) so delegation, training, IP and monitoring data are kept in Site360.
   Without that data the agent finds nothing.

## Decisions
| ID | Decision |
|---|---|
| SA-D01 | One agent for the whole site, not one per module. Site work crosses modules (visit prep needs ISF, delegation, training, IP, action items). |
| SA-D02 | Every tool has a fixed **action level**: **L1 Just do it** (acts, logs), **L2 Approve** (agent prepares, a person accepts), **L3 Never** (agent may only draft text). |
| SA-D03 | L3 actions have **no tool at all** — e-signatures, AE/SAE submission, eligibility decisions, deletes, unblinding, patient data changes. A prompt or a document cannot unlock them. |
| SA-D04 | Per site, an admin may move an L1 tool down to L2 (stricter). Nothing can move up to L1 from L2, or out of L3. |
| SA-D05 | The agent runs on the server only (`lib/api/siteAgent.ts`), as a service identity **on behalf of a named user**. Audit rows show "AI agent on behalf of <user>". Approvals are done by the approving user under their own identity. |
| SA-D06 | Reuse the Trinity pattern (`lib/api/trinity.ts`, `trinity-tools.ts`): read tools run with the user's access, every answer carries proof links `[R#]` to the source records, model runner replaceable in tests. |
| SA-D07 | Every run is stored: plan, each tool call, inputs, result, model, prompt version, server timestamps. Runs and steps are append-only (inspector evidence). |
| SA-D08 | Text from uploaded documents and emails is data, never instructions (prompt-injection guard). Tool calls are validated against the tool registry and the run's user access every time. |
| SA-D09 | Limits per run (max steps, max tool calls) and per site per month (AI cost), plus an on/off switch per site. Over the limit → the run stops and says so. |
| SA-D10 | Three doorways into the same agent: **Today panel** (home), **Approvals inbox**, **Chat side panel**. Chat is not the main interface; nothing important lives only in a chat transcript. |
| SA-D11 | ISF filing by the agent goes to **Draft** (L1) at most; Final needs a person (L2), through the existing ISF filing rules. |
| SA-D12 | Out of the first release: eligibility/pre-screening, reading source documents or EHR, sending anything outside the site (sponsor, IRB). Each needs its own risk review. |
| SA-D13 | Reminders go only to the site's own members (in-app + email via Resend). The agent never emails sponsors, monitors or IRBs. |
| SA-D14 | Approvals expire (default 7 days) if not acted on; the item returns to the Today list. A rejected approval needs a reason and is never retried automatically. |

## Tool registry (first release)
| Tool | Level | Reads / does |
|---|---|---|
| read_site_records (tasks, action items, delegations, qualifications, IP, AEs, deviations, visits, ISF health, ISF queries) | L1 | read only, user's access |
| search_isf / read_isf_document (text) | L1 | read only |
| build_daily_brief | L1 | ranked list for the Today panel |
| check_delegation_vs_training | L1 | delegated before trained, expired training, left staff still delegated |
| build_visit_pack | L1 | open action items, ISF gaps, expiries, deviations since last visit |
| create_site_task / assign_site_task | L1 | `site_tasks` |
| send_staff_reminder | L1 | site members only (SA-D13) |
| file_isf_draft | L1 | ISF record in Draft (SA-D11) |
| file_isf_final | L2 | through ISF filing rules |
| close_monitoring_action_item | L2 | with evidence link |
| update_delegation_log | L2 | add/end a delegation |
| raise_isf_query | L2 | |
| draft_ae_report / draft_deviation_report | L3 (draft text only) | person submits through the normal form |

Adding a tool = registry row + level + tests; levels change only by migration and plan update.

## Goals the agent can run
- **Nightly sweep (scheduled):** expiries (GCP, CV, licence, IP, ISF documents), delegation vs training, overdue
  tasks/action items, safety reporting clocks (warn only) → Today panel + reminders.
- **"Prepare for monitoring visit on <date>"** (from chat or a button on the visit): sweep → tasks/reminders → Draft
  filings → approvals → visit pack → summary "N done, N waiting for you, N risks I can't fix".
- **Amendment roll-out:** after an amendment is filed in the ISF → retraining list, tasks, reconsent reminders.
- **Questions (chat):** answered from site records and filed protocol text, with citations.

## Phases
| Phase | Delivers |
|---|---|
| SA-1 | Read-only agent: tool layer, run log, Today panel with daily brief, nightly cron. No writes. |
| SA-2 | L1 actions: tasks, reminders, ISF Draft filing; per-site settings (switch, limits, level overrides). |
| SA-3 | L2 approvals: approvals table, Approvals inbox, approve/reject with reason, expiry. |
| SA-4 | Chat side panel on Site360 and ISF pages (questions + goals), context from the open record; buttons on existing pages ("Ask agent to prep this visit"). |
| SA-5 | Validation evidence: tool-level tests, L3-cannot-happen test, prompt-injection tests, approval flow OQ, trust-library update. |

## Database (sketch — design properly before SA-1, SQL first, DEV then PROD)
- `site_agent_settings` (site_id, enabled, monthly_limit, max_steps, level_overrides jsonb, standard columns).
- `site_agent_runs` (site_id, study_id null, goal, trigger chat|schedule|button, on_behalf_of, model, prompt_version,
  status, cost, created_at server) — append-only, status changes via a security-definer function.
- `site_agent_steps` (run_id, seq, tool, level, input, output, record refs, created_at server) — append-only.
- `site_agent_approvals` (run_id, step_id, tool, payload, reason, status pending|approved|rejected|expired,
  decided_by, decided_at server, decision_reason) — decided only through `decide_agent_approval()`.
- `site_agent_chats` / messages (per user, soft delete).
- RLS: site members of that site only; no TMF360 table touched.

## UI (inline styles, page-builder conventions)
`app/site360/SiteToday.tsx`, `app/site360/AgentApprovals.tsx`, `app/site360/AgentChat.tsx` (side panel, also on
`/site360/isf`), run detail view (plan + steps + proof links).

## Open for the owner (decide before SA-1)
1. Name shown to users ("Site Coordinator Agent", or a brand name like Trinity)?
2. Which plan tier includes it, and the default monthly AI limit per site?
3. Is email reminder (not only in-app) on by default?
4. First pilot site and study?

## Impact
Coordinators get one ranked daily list instead of checking many screens; expiry and delegation problems are fixed
before the monitor finds them; every AI action has a named owner and a stored run log for inspection. Estimated size:
4–5 build phases. No TMF360 change.
