# Part 69: Site360 CRC workflow (deviations, visit dates, summary, team tasks)

Owner asked on 2026-12-06 after three feedback sessions with a CRC (Irene). Requirements brief:
`Site360-CRC-Feedback-Implementation-Brief.md` v1.0 (owner upload, requirement IDs R-01 to R-13, S-01 to S-09,
E-01 to E-07, tests T-01 to T-23). Owner approved Claude's recommendations on 2026-12-06 ("I go with your
recommendations"). Verdict: **required**: a working CRC asked for every item below, and missed visit windows are a
real source of protocol deviations.
Status: **built 2026-12-06/07** (owner: "build all and push", 2026-12-06 night). The two Irene checkpoints were not
held; her question 1 (actual or planned) became a per-study choice in Schedule rules, and dates start from Cycle 1
Day 1 (question 2, plan default). Show Irene the screens and adjust from her answers.

| Step | Commit | Migration (DEV, then PROD) | Tests (DEV) |
|---|---|---|---|
| 69a deviations page | 2b06694 | 20270125000001 | integration site360-deviations 10/10 |
| 69b + 69c visit dates and screens | 626eb5a | 20270125000002 | unit visit-schedule, integration site360-visits 11/11 |
| 69e Summary + pop-up | 9e7f934 | 20270125000003 | integration site360-summary 7/7 |
| 69d team tasks | b6648e2 | 20270125000004 | integration site360-tasks + server-stamps 13/13 |

E2E `tests/e2e/site360-crc.mjs` covers all five steps in one run. Sites have no time-zone setting, so the Summary week
(Monday to Sunday) and "overdue" use the browser's date, accepted only within one day of the server date.
Each step is committed and tested on its own.

## Build order and checkpoints (Claude's plan, v2)

| # | Step | Waits for | Size |
|---|---|---|---|
| 1 | **69a** Protocol deviations page + lock direct writes | nothing (doesn't depend on Irene's answers) | small |
| 2 | **Gate: Irene's three answers** (below) | owner asks Irene | none |
| 3 | **69b + 69c together**: schedule rules, visit records, dates on screens | the gate | largest |
| 4 | **Checkpoint: show Irene** the dates on DEV (or screenshots) and adjust | 69b+69c | none |
| 5 | **69e** Summary tab + login pop-up | the checkpoint | medium |
| 6 | **69d** Assign tasks to team members | nothing; last because it adds the least for Irene | small |

Why this order: deviations are a quick visible win and close a security gap. The dates are what Irene cares about
most, and the summary is only as good as the dates under it, so the summary waits until she has seen them. 69b and 69c
ship together because rules with no screen show nothing.

**Questions for Irene before 69b (the gate).** Her answers set the hardest part, the date rules:
1. In your studies, does the next cycle count from the **actual** start of the previous cycle (a delay moves every
   later cycle) or from the **planned** start (a delay does not move the later cycles)? Does that differ by study?
2. Should dates start from **Cycle 1 Day 1** (first dose) or from **enrolment**? (Plan default: Cycle 1 Day 1,
   because enrolment and first dose are often days or weeks apart.)
3. How do follow-ups run after treatment ends? For example "30 days after the last dose, then every 90 days", and are
   they calls, office visits or both?
If her answers don't fit the rules below, change the rules in this plan before building.

**Scope rule (owner decision 2026-12-04, required features only):** build only R-01 to R-13 as cut down below. Cover
the common protocol shapes (repeating cycles, fixed study days, follow-up every N days); anything unusual is handled
by staff booking the real date with a reason, not by modelling every protocol.

**This part builds the participant visit calendar that Part 64c planned and parked** ("restart when a site asks").
A site has now asked. It reuses the Part 68 visit plan (same tables, same PI approval) instead of the separate 64b
model, and leaves out the 64c visit-day step checklist (not asked for).

## In plain English

Irene's message: *"Don't make me go looking. Show me what's coming."*

1. **Deviations get their own page.** Today they are only a number on Safety Reporting. Safety Reporting keeps AEs and
   SAEs. A deviation can point to a related AE, so nothing is entered twice.
2. **The site enters the cycle length once.** In the study's visit plan (the Part 68 one), for example "a cycle is 28
   days, up to 6 cycles, the next cycle counts from the actual start of the previous one". The PI approves it as today.
3. **Every participant's next visit appears on its own.** The system works out the next one or two visits from those
   rules and the dates the staff enter. It shows them on the participant list, at the top of the participant's page
   and on a new **Visits & follow-ups** page. When a visit is done, the next one moves into view.
4. **Three kinds of date, never mixed up.** *Estimated* (the system worked it out), *Appointment* (the site booked it)
   and *Done on* (the visit happened). Changing an appointment never moves the protocol window.
5. **Summary tab under Dashboard.** This week and next week, day by day: visits, follow-ups, what to prepare, tasks.
   Each user can also turn on **"Show this when I open Site360"** (once a day). The tab is there either way.
6. **Tasks go to a real team member** picked from the study team, with a "My tasks" filter.

The system never decides that something is a deviation, never marks a visit done by itself and never uses AI to work
out dates.

## What exists today (checked 2026-12-06)

| Area | Today | Source |
|---|---|---|
| Deviations | Table `protocol_deviations`. Shown only as a count tile on Safety Reporting and in the participant page's "Protocol deviations" list. No page lists them, and Site360 has no screen to log one (only Participant360 missed diaries suggest them). | `app/site360/page.tsx:771`, `app/site360/ParticipantDetail.tsx:306`, `app/site360/participant360/follow-up/page.tsx:903` |
| Deviation columns | id, site/study/org, participant_id, deviation_number, description, deviation_date, category, severity, capa_required, capa_description, status, reported_by, created/updated_at, source_activity_id, reviewed_by/_email/_at, review_reason. **No soft-delete columns, no AE link.** | DEV information_schema |
| Deviation + task write access | RLS policies `org isolation` and `site360 study access` are **ALL**: a signed-in user can insert, update and delete rows straight from the browser. | PROD pg_policies |
| "Diary follow-up" | The Participant360 diary windows page (missed diary entries, calls, corrections). Not clinical follow-up visits. | `app/site360/page.tsx:76`, `app/site360/participant360/follow-up/page.tsx` |
| Visit plan | Part 68 `visit_plans` / `visit_plan_versions` (draft → PI-approved → retired). Each visit has `day`, `window_before`, `window_after`, `timing_label`. No cycle rule, no follow-up rule. | `supabase/migrations/20270124000001_part68ab_source_documents.sql:15-63`, `lib/site360/sourceDocs.ts:45-56` |
| Participant visit dates | None. No table stores a participant's target, appointment or actual visit dates. | migrations search |
| Participant status | screening → enrolled → randomized / active → follow_up → completed; withdrawn, screen_failed, lost_to_follow_up. Changed only through the audited status function. | `app/site360/ParticipantStatus.tsx:17-60` |
| Tasks | `site_tasks` has `assigned_to uuid` (unused) and `assigned_to_name` (free text typed in the form). Created from the browser; server stamps from Fix 22. | `app/site360/page.tsx:199,337,999`, `supabase/migrations/20270106000001_fix22_site360_server_stamps.sql:32-62` |
| Study team | `study_members` (user_id, full_name, role, is_active, site_ids, expires_at). | `app/site360/StudyTeam.tsx:41` |
| Per-user settings | None found. | |
| PROD data (query 2026-12-06) | 0 deviations, 0 tasks, 0 visit plan versions, 3 participants (2 enrolled, 1 screening). **No backfill needed.** | `scripts/prod-inventory.sql`-style read-only count |

## Design rules (fixed)
1. **Site360 only** (Rule 2). New tables are Site360 tables; `participants` and `studies` are only read.
2. **One schedule source.** The participant list, participant page, Visits & follow-ups, Summary and the pop-up all call
   the same pure function (`lib/site360/visitSchedule.ts`). No second copy of the rules.
3. **Rules come from the approved visit plan only** (S-03). No approved plan, or no cycle length → the screens say
   "Set the visit schedule in Source documents" and show no dates. No default window is invented: a window of 0 shows
   as "No window set".
4. **Estimates are computed, facts are stored.** Only what a person enters is saved (appointment, done-on date, missed,
   prep note). Estimated dates are computed when the page loads. This means no nightly job, no recalculation writes and
   no duplicate rows (S-05).
5. **Server timestamps only** (Rule 10). The *done-on* date is a clinical fact the person enters (as in Part 64 rule 4);
   every save is stamped by the database with the person and time.
6. **Audit everything** (S-04). Every visit-date change, deviation change, task assignment and preference change goes
   through a database function that writes `site360_audit_trail` (old value, new value, reason, person, server time).
7. **Soft delete only** (Rule 9). Deviations and visit records are voided with a reason, never deleted.
8. **People decide** (brief §10). The system can *offer* "Log a deviation" for a missed or out-of-window visit, prefilled.
   A person submits it. Major/minor is always chosen by a person.
9. **No AI in this part.** The Summary is a plain list built from records. Trinity narration is parked (E-03).
10. House design (`docs/design-system.md`), inline styles, no visible em dashes, "What happens next:" lines before
    saves, loading/empty/error states, keyboard-usable pop-up.

## Scheduling rules (69b)

Added to the Part 68 visit plan content (`ContentSchema` in `lib/site360/sourceDocs.ts`), so they are versioned and
PI-approved with the rest of the plan. A protocol amendment = a new plan version (S-08).

**Plan level (new `schedule` object, optional):**

| Field | Meaning |
|---|---|
| `cycle_length_days` | 1 to 365. Required if any visit is a cycle visit. |
| `max_cycles` | Number, or empty = until the participant leaves treatment. |
| `cycle_anchor` | `previous_actual` (next cycle counts from the actual Day 1 of the previous cycle) or `planned` (all cycles count from Cycle 1 Day 1). **No default:** the person must pick one before approval. |
| `follow_up_every_days` | Optional repeat interval for follow-up contacts (for example 90). |
| `follow_up_max` | Optional number of follow-up contacts. |

**Visit level (new `kind` on each visit; existing visits default to `fixed`):**

| Kind | Date rule |
|---|---|
| `fixed` | Study day from Cycle 1 Day 1 (Day 1 = that date, Day 15 = +14 days, negative = screening). The existing `day` field. |
| `cycle` | Repeats every cycle. `day` = day within the cycle (Day 1, Day 8, Day 15). Named "Cycle N Day D". |
| `eot` | End of treatment. Date entered by staff (the anchor for follow-up). At most one. |
| `follow_up` | `day` = days after the end-of-treatment date; repeats with `follow_up_every_days` if set. |

Day 1 of the study is **the done-on date of the first Day 1 visit** (the first cycle visit with day 1, or the fixed visit
with day 1). Until that is entered, the participant shows "Waiting for Day 1 date" (or the Day 1 appointment if booked).
Enrolment is not treated as treatment start (brief §5.5).

**Schedule-only plans (Irene: "enter the number at setup").** Today Part 68 refuses approval unless every visit has
assessments and every assessment has fields (`lib/site360/sourceDocs.ts:81-92`, database check at
`20270124000001_part68ab_source_documents.sql:280`). A site that only wants dates would first have to build every
worksheet, and it won't. Change: a version may be approved with **visits and schedule rules but no assessments**
("schedule only"). Both checks (code and database) are relaxed for that case only: no assessments at all is allowed,
but a visit that lists assessments still needs them to have fields. On a schedule-only version, the worksheet PDF and
ISF filing buttons are off with the note "Add assessments to make worksheets"; adding them later is a new version, as
today. The PI still approves (one password re-check), because the windows decide what counts as out of window.
The builder gets a **Quick setup** start: cycle length, number of cycles, which date it counts from, window ± days,
follow-up interval. It creates the cycle Day 1 visit (and EOT and follow-up visits if asked), ready to approve.

Validation (on top of Part 68's): unique visit codes, cycle visits need a cycle length, follow-up visits need an `eot`
visit, `cycle_anchor` picked, windows not negative. Plain-English messages, as in Part 68.

**Calculation (pure, unit-tested, date-only arithmetic, no time zones in protocol dates):**
- Cycle N Day 1 target: `previous_actual` → actual Day 1 of cycle N-1 + length (if that actual is missing, the
  estimate chains from the previous estimate and is labelled *Projected*); `planned` → C1D1 + (N-1) × length.
- Cycle N Day D target: that cycle's Day 1 (actual if done, else target) + (D-1).
- Window: target − `window_before` to target + `window_after`.
- Stops at `max_cycles`, or when the participant is completed, withdrawn, screen failed or lost to follow-up. Status
  Follow-up stops new cycle visits and starts follow-up visits once the EOT date is entered.
- Worked examples (brief T-04 to T-07, used as unit tests): 28-day `previous_actual`, C1D1 done 2026-12-06 → C2D1
  2027-01-03, C3D1 projected 2027-01-31; C2D1 done 2027-01-05 → C3D1 2027-02-02, C4D1 2027-03-02; same with `planned`
  → C3D1 stays 2027-01-31; 15-day → 2026-12-21, then 2027-01-05.

**"Next 1 to 2 visits":** the earliest one or two occurrences that are not done, missed or not-done, with target or
appointment today or later, marked **Next** and **Then**. Any visit past its window end with no done-on date shows
separately as **Overdue** above them (T-22), so the rolling view never hides missed work. "Full schedule" opens every
occurrence (done, overdue, upcoming, projected to the stop rule, capped at 52 rows).

## Build steps

### 69a Protocol deviations page (R-02) + lock direct writes
SQL (DEV first, then PROD):
- `protocol_deviations` gains `ae_report_id uuid null references ae_reports(id)`, `capa_*` stays,
  soft-delete columns (`voided_at`, `voided_by`, `void_reason`), `closed_at`, `closed_by`, `row_version`.
- RLS: replace the two ALL policies with **select-only** policies for users. Writes only through
  `site360_deviation_save(...)` and `site360_deviation_void(...)` (security definer, study access check, server-set
  number `DEV-001` per study, audit entry). Participant360's confirm/dismiss function keeps working (checked in tests).
- Statuses: `Suggested`, `Dismissed` (existing, from Participant360), `Open`, `Under review`, `Closed`.
API: `POST/PATCH /api/v1/site360/deviations` (requireUser, parseBody, writeAudit pattern).
UI: new `app/site360/Deviations.tsx`, nav item **Protocol deviations** under Study, after Safety Reporting.
- Tiles: Open, Major, Under review, Closed this month. Table: number, participant, date, category (missed visit,
  out-of-window visit, missed assessment, consent, eligibility, IP, other), severity (Major / Minor, chosen by the person),
  status, related AE.
- Log / edit modal: participant (optional), date, category, description, severity, CAPA needed + text, related AE
  (picker of that participant's AEs). Close needs a short closing note. Void needs a reason.
- Suggested deviations from diaries are listed with a link to their review on the Diaries page.
Safety Reporting: remove the Deviations tile (4th tile becomes "Closed"); page stays AEs/SAEs. The AE list shows a
small "1 linked deviation" link where one exists.
Tests: integration (save, number, void, study isolation, browser cannot insert/delete directly, P360 confirm still
works), e2e (log, edit, close, void, link AE, Safety page has no deviation tile).

### 69b Visit schedule rules and participant visit records (R-07, R-08, R-09)
SQL:
- `participant_visits`: id, org_id, site_id, study_id, participant_id, plan_version_id, occurrence_key
  (`C3.D1`, `V.SCR`, `EOT`, `FU.2`), visit_key, target_date and window_start/end (snapshot of what the rule said when
  the record was made), appointment_date, done_on, status (`booked`, `done`, `missed`, `not_done`), reason, prep_note,
  row_version, created_by/_email/_at, updated_by/_email/_at, void columns. Unique (participant_id, occurrence_key)
  among non-voided rows. RLS select-only; writes through `site360_visit_record(...)` with optimistic `row_version`.
- Reason required when: an appointment changes, an appointment or done-on date is outside the window, a visit is marked
  missed or not done, a done-on date is corrected. Outside-window and missed responses carry `offer_deviation: true`.
- Withdrawn / completed participant: nothing is deleted; booked future appointments show "No longer applicable".
Code: `lib/site360/visitSchedule.ts` (pure): `expandSchedule(plan, participant, records, today)` →
occurrences with state `done | overdue | next | then | estimated | projected | waiting_anchor | not_applicable`.
`ContentSchema` + `contentProblems` gain the rules above; the Part 68 builder gets a **Schedule rules** card (cycle
length, max cycles, anchor choice, follow-up interval) and a "Kind" column per visit. Preview: "For a participant whose
Cycle 1 Day 1 is today, the next visits fall on ...".
API: `GET /api/v1/site360/visits?study=&participant=` (computed schedule), `POST /api/v1/site360/visits` (record).
Tests (in addition): unit + integration for schedule-only approval (allowed with no assessments; still refused
when a listed assessment has no fields; worksheet and filing refused for a schedule-only version; Part 68 tests
unchanged).
Tests: unit (T-04 to T-07, T-21 month/year/leap day, T-22, stop rules, amendment keeps old version on done rows),
integration (record, reasons, duplicates and retries T-11, isolation T-16, audit old/new T-19).

### 69c Show the dates (R-05, R-06, R-03, R-04)
- **Participant list:** new columns **Next visit** (bold, with a "Next" text label, not colour alone) and **Then**
  (lighter), each "Cycle 2 Day 1 · Jan 3 · Estimated" / "Booked" / "Overdue". The Language column moves off the list
  (it stays on the participant record). Statuses with nothing ahead show "No visits ahead".
- **Participant page:** a "Next visits" card at the top beside status: Next and Then, the window, and buttons
  **Book appointment**, **Record visit done**, **Mark missed**, plus **Full schedule**.
- **Visits & follow-ups** (new panel under Participants, first sub-item): tiles Due today, Next 7 days, Overdue,
  Done this month; then the upcoming list (all participants, next 14 days, filter Active / Follow-up / All), overdue
  first. Each row opens the participant's Next visits card. Follow-up contacts (phone, office, survival) are follow-up
  visits from the plan, so they appear here with the rest.
- **Rename "Diary follow-up" → "Diaries"** in the menu and page heading only. The route
  `/site360/participant360/follow-up` stays as it is, so links and history are unchanged (S-02).
  *Differs from the brief's R-03 wording on purpose, owner approved 2026-12-06:* the diary page is about Participant360
  diaries, so naming it "Follow-up" would move the confusion, not fix it. Irene's "follow-up" (calls, office visits,
  survival contacts with dates on top) is the Visits & follow-ups page.
Tests: e2e on DEV fixtures (list columns, rolling after recording done, overdue stays visible, Diaries label, old URL
works).

### 69d Assign tasks to team members (R-01)
- The task form's free-text "Assign To" becomes a picker of active study team members for this site
  (`study_members`, not expired). Saves `assigned_to` + name. Optional link to a participant and a visit occurrence.
- Writes move to `POST/PATCH /api/v1/site360/tasks` (checks the assignee is on the study team, S-01); `site_tasks`
  RLS becomes select-only for users, so tasks can't be deleted from the browser any more (cancel = status Cancelled
  with a reason).
- Task list gets a **My tasks / All** switch; the nav badge counts my open tasks.
- Existing rows: PROD has 0, so no backfill.
Tests: integration (assign to member ok, outsider refused T-12, isolation), e2e.

### 69e Summary tab and login pop-up (R-10, R-11, R-12, R-13)
SQL: `site360_user_prefs` (user_id pk, summary_on_login boolean default **false**, summary_last_shown_on date,
updated_at server). RLS: a user reads and writes only their own row, through `site360_set_pref(...)`.
API: `GET /api/v1/site360/summary?study=&week=this|next` built from the same `visitSchedule` function plus tasks,
open deviations and open AEs. Week = Monday to Sunday in the site's time zone (if sites have no time-zone setting,
use the browser zone and note it; check at build).
UI:
- Nav: **Summary** directly under Dashboard.
- Page: "Good morning, {first name}" · the week's dates · "Updated {time}" · Refresh. Counts: visits (booked /
  estimated shown apart), follow-ups, tasks, overdue. Then **Needs attention** (overdue visits, windows ending in 3
  days, overdue tasks). Then day by day: participant code, visit, Booked/Estimated, prep note. Then My tasks, then open
  deviations and AEs as counts with links. This week / Next week switch. Participant codes only, no names.
- **Prep note** on a visit ("Prep: lab kits, call pharmacy"): added from the visit card or the summary row; saved on
  `participant_visits.prep_note` with audit (R-13). Bigger jobs are tasks linked to the visit.
- Toggle at the top: **Show this summary when I open Site360** (off by default). When on, the summary opens as a
  dismissible dialog on the first Site360 visit of each day (server `summary_last_shown_on`, so shared computers and
  user switches behave, T-14, T-15). Closing it never blocks work; if loading fails the dialog shows a short message
  and closes.
Tests: integration (week ranges, own prefs only, isolation), e2e (tab order, toggle per user, shown once a day,
Escape closes it, This/Next week).

## Who can do what
- Edit schedule rules: the roles that edit Part 68 visit plans. Approve: the PI (Part 68 reauth), unchanged.
- Book, record done, mark missed, prep notes, deviations, tasks: Site360 write roles for the study (same check as
  participant status changes). Read-only roles see everything but get no buttons; the API refuses them too.
- Summary preference: each user, for themselves only.

## Parked (not asked for by the CRC; restart only when asked)
Treatment holds as a separate state (a delay is handled by booking a later appointment with a reason) · visit-prep
checklist templates and auto-generated tasks (E-04) · Trinity AI narration of the summary (E-03) · dashboard summary
widget (E-01) · pop-up frequency and default period options (E-02) · calendar sync (E-07) · workload views · email or
push reminders · the 64c step-by-step visit checklist with delegation checks.

## Migration and rollback
PROD has no deviation, task or visit plan rows (query 2026-12-06), so every migration is additive with no backfill.
Each migration: DEV first, integration tests, then a PROD dry run in a rolled-back transaction (no writes to audited
tables), then apply on owner OK. Rollback: the new tables and columns are unused by older code; the RLS changes are
the only behaviour change, and their old policies are recorded in the migration header to restore if needed.

## Definition of done (per step)
Unit + integration (DEV) + e2e pass · `SUPABASE_SERVICE_ROLE_KEY=placeholder npm run build` clean · pre-commit check ·
compliance agent review · `docs/validation` / SOP rows updated where a GxP function changes · local commit · push and
PROD migration only on owner OK.

## Requirement coverage
R-01 69d · R-02 69a · R-03/R-04 69c (naming as decided above) · R-05/R-06 69c · R-07/R-08/R-09 69b ·
R-10/R-11/R-12/R-13 69e · S-01 every API · S-02 69a/69c · S-03 69b · S-04/S-05 69b · S-06 no AI, codes only in summary ·
S-07 house design · S-08 plan versions · S-09 empty/missing-anchor states. E-01 to E-07 parked.
