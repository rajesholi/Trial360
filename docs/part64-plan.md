# Part 64: Site360 Visits, Phase 1 (visit plans and visit checklists)

Owner asked on 2026-12-04, after reviewing CRC-Hub (crc-checklist.com, by Triradial). CRC-Hub turns a protocol into a
checklist for each visit and a schedule for the site. It has no compliance features: no audit trail, no Part 11, no
delegation check, no ISF.
Status: **64a (delegation log) built on DEV 2026-12-04, waiting for owner review; 64b to 64d PARKED.**
Owner decision 2026-12-04: build only what is absolutely required (memory rule "required features only"). The
delegation log is required (GCP: the PI keeps a delegation log; Site360 had the table but no screen, and any signed-in
user could write to it directly). Visit plans, checklists and the AI draft (64b to 64d) are not required yet: restart
them when a site asks for visit checklists or when CTMS360 starts. Open questions 1 to 4 answered as recommended.

**64a result:** migration `20270114000001_part64a_delegation_log.sql` on DEV only. Integration
`site360-delegations` 16/16, unit `site360-delegation` 13/13 (all unit 267/267), related Site360 integration 26/26,
browser `tests/e2e/site360-delegations.mjs` 18/18, build and pre-commit clean.
Changes from the plan while building:
- Delegations are per study (a `study_id` column was added); one open delegation per person per study.
- The person must be on the study team (Fix 21) and an active site user.
- The PI is the organisation role Investigator or PI (as for ISF signatures) or study team role PI. The PI can sign
  several delegations at once, with one password re-check (the ISF signature check, purpose `site_delegation_sign`).
- Ending is allowed for the write roles and the PI. A signed delegation never changes (database guard, even for the
  service role).
- "Export to PDF and file into the ISF" became a **Print log** button (browser print, or save as PDF). Filing the
  printout into the ISF is done by a person through the normal ISF filing; automatic filing is not required now.
- Training check: warn only (decision 1). Warnings also for inactive accounts, people who left the study team and
  expired delegations.

## In plain English

Today Site360 keeps the site's paperwork in order (ISF, training, inspections) and sends questionnaires to
participants (Participant360). It does not help with the clinic visit itself.

This part adds a **Visits** page to Site360:

1. **Visit plan per study.** The coordinator writes down the study's visits (Screening, Day 1, Week 4 and so on), the
   window allowed for each one ("Day 28, plus or minus 3 days"), and the steps at each visit (consent check, vitals,
   blood draw, dispense study drug). The PI approves the plan before it is used.
2. **Each participant's visit calendar.** When a participant is marked Enrolled, the system works out their visit dates
   and windows from the plan.
3. **Checklist on visit day.** The coordinator opens the visit and ticks off each step. Every tick records who did it
   and when (server clock), in the audit trail.
4. **Delegation check.** A step such as "Dispense study drug" can only be ticked by someone the PI has delegated that
   task to, with the delegation signed and in date. Nobody else can tick it.
5. **AI first draft (last step of this part).** The site's AI reads the protocol's schedule of activities and drafts
   the visit plan. A person checks and edits it, and the PI approves it. The AI never approves anything.

**Positioning:** "Every visit, done by the right person, with the proof already filed."

## Recommendation
Approve with the four answers in "Open questions" as recommended. Build in the order 64a → 64d. Each sub-part works on
its own, so we can stop after any of them. Rough size: 2 to 3 weeks for all four.

## Design rules (fixed)
1. **Site360 only.** New tables are Site360 tables; nothing reads or writes TMF360 tables (Rule 2). Trinity's agent
   (Part 63) stays TMF360-only; the visit plan draft uses its own Site360 AI setting (like ISF filing suggestions).
2. **The plan is versioned from day one.** A visit plan is never edited after approval; a change makes a new version.
   Phase 2 (amendments) builds on this.
3. **Ticks are events, not edits.** A wrong tick is corrected by a new "undo" event with a reason. The original stays.
4. **Server timestamps only** (Rule 10). The person may enter the **date the visit happened** (a clinical fact, a date
   field), but every record's own time is stamped by the database.
5. **Soft delete only** (Rule 9). Audit rows in `site360_audit_trail` for every change.
6. **Least patient data.** Screens show the participant code, not the name. The AI never sees participant data, only
   the protocol text.
7. **The manual feature comes first, the AI last** (same rule as Part 63).
8. Inline styles, the house design (`docs/design-system.md`), no em dashes in UI text.

## What exists today (checked on DEV, 2026-12-04)
- `participants` (study_id, site_id, participant_code, status, enrolled_at, withdrawn_at): enrolment date is the anchor.
- `staff_delegations` (site_id, staff_user_id, role, delegated_tasks jsonb, effective_date, expiry_date, signed_by_pi,
  signed_at): **the table exists but no page or API uses it.** 64a adds the screen.
- `isf_training_records` (user, topic, valid_until, revoked_at): used for the optional training check.
- `isf_reauth_proofs`: password re-check for signatures, reused for PI approval and PI signing of delegations.
- `protocol_deviations`: a missed visit offers to start a deviation (a person fills it in and submits it).
- `site360_audit_trail`: one row per change.
- `isf_ai_settings`: one AI switch per site; 64d adds one more switch.
- Participant360 schedule maths (`lib/p360/schedule.ts`): windows from enrolment, already tested for time zones.

## Sub-parts

### 64a Delegation log (prerequisite)
Without it the delegation check has nothing to check.
- SQL: add `task_codes text[]` to `staff_delegations` (from a fixed list, below), plus soft-delete and end columns
  (`ended_at`, `ended_by`, `end_reason`). Server stamps; `signed_at` set only by the signing function.
- Fixed task list (site can't invent codes in Phase 1): `consent`, `eligibility`, `medical_history`, `physical_exam`,
  `vitals`, `ecg`, `sample_collection`, `sample_processing`, `ip_dispensing`, `ip_accountability`, `ae_assessment`,
  `crf_entry`, `questionnaires`, `scheduling`, `other` (free-text label).
- Functions: `site_add_delegation`, `site_end_delegation` (reason), `site_sign_delegation` (PI only, reauth proof).
- API: `GET/POST /api/site360/delegations`, `POST .../:id/sign`, `POST .../:id/end`.
- UI: Site360 → Study team → **Delegation log** tab. Table of staff, tasks, dates, PI signed. Export to PDF for the ISF
  (file into ISF as a Draft record; a person makes it Final).
- Warning badges: delegated but training expired; delegation expired; staff left the site but still delegated.

### 64b Visit plan builder (manual) and PI approval
SQL:
- `visit_plans`: id, org_id, site_id, study_id, name, created_by, created_at, soft-delete columns. One per study per
  site.
- `visit_plan_versions`: id, plan_id, version_number, protocol_version_label, status (`draft`, `active`, `retired`),
  created_by, created_at, approved_by, approved_by_email, approved_at, approval_proof_id (reauth), retired_at.
  Guard trigger: only `draft` → `active` → `retired`; an `active` version and its children can't be changed; only one
  `active` version per plan.
- `visit_plan_visits`: id, version_id, code (`V1`), name, anchor (`enrolment` or `visit:<code>`), day_offset,
  window_before_days, window_after_days, optional (bool), sort_order.
- `visit_plan_steps`: id, visit_id, title, instructions, task_code (nullable; from the 64a list), needs_delegation
  (bool, default true when task_code is set), required (bool), protocol_ref (for example "Section 8.2"), sort_order.
- RLS: site members of that site read; writes only through the API functions.

API: create plan, save draft (whole version as one JSON, validated by code: unique visit codes, anchors that point to
an earlier visit, windows not negative, no loops), copy a version into a new draft, `approve` (PI, reauth), `retire`.

UI: Site360 → **Visits** → **Visit plan** tab. A grid of visits (rows) and steps, the same "schedule of activities"
table sites know from protocols. Draft badge, "Approve plan" for the PI with password re-check, version history.
Preview: "For a participant enrolled today, the visits fall on …".

### 64c Participant visit calendar and visit-day checklist
SQL:
- `participant_visits`: id, org_id, site_id, study_id, participant_id, version_id, visit_id, target_date,
  window_start, window_end, status (`scheduled`, `in_progress`, `completed`, `missed`, `not_done`, `cancelled`),
  visit_date (date entered by the person), created_at, updated_at (server).
  Created by a database trigger when a participant becomes Enrolled and the study has an active plan (same pattern as
  Part 47 windows). Visits anchored on an earlier visit get their dates when that visit is completed.
  Withdrawn or completed participant → future visits `cancelled`.
- `visit_step_events` (append-only): id, participant_visit_id, step_id, action (`done`, `not_done`, `not_applicable`,
  `undo`), reason (required for `not_done`, `not_applicable`, `undo`), actor_id, actor_email, delegation_id (the
  delegation that allowed it), created_at (server). The current state of a step = its latest event.
- Nightly job: a visit past `window_end` that isn't completed → `missed`, and a task for the coordinator
  ("Visit V3 for P-012 was missed. Record a deviation?"). The system never files the deviation itself.

The delegation check (in the database function, not only in the browser): a step with `needs_delegation` can be
marked done only by a user with a delegation that covers its task code, is PI-signed, has started, hasn't expired and
hasn't ended. Refused → plain message: "You are not delegated for Dispense study drug. Ask the PI to add it to your
delegation." Training check: warn only in Phase 1 (see open question 1).

Visit complete: all required steps are `done`, `not_done` with a reason or `not_applicable` with a reason. The person
enters the visit date (must be inside the window or they give a reason; outside the window also offers a deviation).

UI: Site360 → **Visits**:
- **Today** tab: visits due today and this week, overdue visits, missed visits; filters by study.
- **Participants** tab: each participant's visit calendar with windows (green in window, amber closing, red missed).
- **Visit checklist** (opens from either): steps in order with protocol refs and instructions, a tick per step, who
  ticked it and when, "Not done" and "Not applicable" with a reason, undo with a reason. Steps the user isn't delegated
  for are shown locked with the reason. "Print blank worksheet" for sites that work on paper.

### 64d AI first draft of the visit plan (Site360 AI)
- SQL: `isf_ai_settings` gains `visit_plan_drafts boolean default false` (or a `site_ai_settings` table if the
  ISF-named one reads wrong; decide in the build). `visit_plan_ai_drafts` (append-only): site_id, study_id, plan
  version created, source ISF record id, file hash, model, prompt_version, output jsonb, page refs, usage, created_by,
  created_at.
- Input: the protocol document already filed in the site's ISF (the person picks it). Text from the document is data,
  never instructions.
- Output: a **draft** plan version (64b format) with a `protocol_ref` on every visit and step, plus a list of "things I
  wasn't sure about". Validated by the same code as manual drafts. The person edits; the PI approves as in 64b.
- Every AI-made visit and step is labelled "Drafted by AI. Check against the protocol" until a person edits or
  confirms it.
- Cost and token figures go to the internal AI cost panel only, never to the client (owner rule 2026-12-03).
- Evals (per `.claude/rules/ai-agent-work.md`): promptfoo set of 5 public protocols with known schedules of activities;
  measure visits found, windows right, steps right. Target agreed with the owner before release.
- SOP-009: one new entry (context of use: drafting only; risk: medium; control: PI approval).

## Tests
- Integration (DEV): 401 signed out; other site and other org can't read or write; only the PI can approve or sign;
  approved version can't be changed; one active version per plan; enrolment creates the right visits; withdrawal
  cancels future visits; tick refused without a delegation, with an expired one, an unsigned one, an ended one; undo
  needs a reason; nobody can update or delete an event row; missed-visit job; client-sent timestamps ignored.
- Unit: plan validator (loops, bad anchors, windows), date maths (reuse Part 47 time-zone cases), status from events.
- E2E: `tests/e2e/site-visits.mjs` (build plan → approve → enrol → tick steps → complete visit; refused tick).
- Compliance agent before each commit.

## Out of scope (Phase 2 or later)
- Protocol amendments: compare versions and move participants to a new version (Phase 2).
- Booking staff and rooms (fold into CTMS360 when it starts).
- Billing, EDC data entry, EHR, sending anything to the sponsor.
- Plans shared across several sites of one network (Phase 1: copy a plan to another site).

## Open questions for the owner (my recommendation first)
1. **Training check on a tick: warn or block?** Recommend **warn** in Phase 1 (training records may be incomplete at
   first), block later as a site setting. Delegation is always **block**.
2. **Who approves a visit plan?** Recommend **PI only**, with password re-check. A Sub-I designee can come later.
3. **Plan per site or shared?** Recommend **per site** with "copy to another site". Simpler and matches how site
   staff work today.
4. **AI draft on by default?** Recommend **off** until the site turns it on (same as ISF filing suggestions).

## What changes in the system and the impact
- New: Site360 Visits page (Today, Participants, Visit plan), Delegation log tab, 6 new tables, 1 changed table,
  one nightly job, one new AI feature behind a switch.
- Unchanged: TMF360, Trinity, ISF filing, Participant360 schedules.
- Impact: Site360 becomes a tool site staff use every visit day, not only before audits, and the delegation check plus
  audit trail is something CRC-Hub doesn't offer.
