# Part 47: Participant360 study schedules and diary windows

Phase 1 (second half) and the core of Phase 3 of `docs/participant360/plan.md` (D04, D09, D10, D11, D23).
Status: **built on DEV 2026-11-26, waiting for owner review** (migration `20261223000001` on DEV only).

**Result:** unit 213/213 (13 new schedule tests, window times checked against Postgres including the spring gap and
the repeated autumn hour), integration `p360-schedules` 23/23 and `p360-accounts` 17/17, browser tests
`p360-schedules` 13/13, `p360-library` 19/19, `p360-signin` 19/19, build and pre-commit clean.

**Changes from the plan while building:**
- Windows are created at enrolment, usually before the participant sets up their account. So saving the
  participant's time zone at set-up now **re-times the windows that haven't started** into that zone (same day
  number, same local opening time); open and past windows never move. Logged in the audit trail.
- Opening "/me" in the portal marks that participant's closed windows missed first, so the screen is never behind
  the 15-minute database job.
- The portal's made-up content (journey dates, "Central Hospital, Room 3B", fixed progress bars) is logged as Fix 18.

## In plain English

Part 46 lets a site build and publish a questionnaire. Nothing yet sends it to participants. This part adds the
**schedule**: "for study X, give the *Daily symptom diary v1* to every enrolled participant, every evening from
18:00 to 23:59, starting the day after enrolment, for 28 days".

Then the system does the rest by itself:
- when Site360 marks a participant **Enrolled**, their 28 diary windows are created at once, in their own time zone;
- each window **opens and closes by the clock** (the portal shows "Start now" only while it is open);
- a window that closes with no answer is marked **Missed** by the server, never by the phone;
- when a participant is **Withdrawn** or **Completed**, their future windows are cancelled (answers already given stay).

**My recommendation:** approve as written. Two choices I made, both low risk:
1. **Use Supabase's built-in scheduler (pg_cron) to mark missed windows every 15 minutes.** Our Vercel daily jobs
   run once a day, which is too slow. pg_cron runs inside the database, needs no new service, and costs nothing extra.
2. **Create all of a participant's windows at enrolment** (a schedule must have an end, at most 400 windows). Then no
   job has to "open" windows; opening is just the clock, so it is exact to the minute.

## Decisions

| # | Decision | Why |
|---|---|---|
| P47-1 | **A schedule entry** (extends the existing `study_instrument_config` table) = study + one *published* questionnaire version + how often (once / daily / weekly / every N days) + first day (days after enrolment, default 1) + number of windows (1 to 400) + opening time (local, e.g. 18:00) + how long it stays open (1 to 48 hours, no overlap with the next window) + default time zone. | D09. Covers diaries, weekly and one-off questionnaires. |
| P47-2 | **States: Draft → Active → Ended.** Coordinators and Investigators/PIs draft; **only an Investigator/PI activates or ends**, with a reason (audit trail). An active entry can't be edited: to change it, end it and activate a new one. Changes only affect windows that have **not started yet**; past and open windows are never touched. | Protocol-driven change control; same rule as questionnaires (Part 46). |
| P47-3 | **Windows are created at enrolment.** A database trigger on `participants` (status or enrolment date change) calls one Participant360 function. Enrolled / Active / Randomized → create missing windows for every active entry. Withdrawn / Completed / Screen failed / Lost to follow-up → cancel windows that have no answer and haven't closed (reason recorded). Nothing is ever deleted. Activating an entry also creates windows for participants already enrolled (only windows that start in the future). | D04. Works whichever screen changes the status. |
| P47-4 | **Anchor:** the enrolment date in the participant's time zone. **Time zone:** the participant's own (saved from their phone when they set up their account, P47-8), otherwise the entry's default time zone. Daylight-saving changes are handled (local 18:00 stays 18:00). If a participant later moves time zone, existing windows keep their times (travel handling later). | D09; R01 (time-zone clarity). |
| P47-5 | **Open/closed is decided by the clock, on the server and in the portal.** Stored statuses: scheduled, completed, missing, cancelled (the old "due" is read as scheduled). The portal's "Start now" uses the window times, not a stored flag. | Exact to the minute; nothing to keep in step. |
| P47-6 | **Missed windows:** `p360_close_windows()` marks windows whose close time has passed with no answer as **missing** (server time), runs every 15 minutes through pg_cron, and is also run before the site or portal reads windows, so the screen is never behind. An offline entry made inside the window still counts if it syncs within 72 hours: it turns that missed window into completed, marked "offline". | D10, D11 (Part 45 offline rule). |
| P47-7 | **Burden check:** the schedule page shows minutes per participant per week (questionnaire minutes × windows per week) and warns above 30 minutes a week. Warning only. | D23. |
| P47-8 | **Time zone at sign-up:** the account set-up page sends the phone's time zone; it is stored in `participant_preferences` and shown to the site. | Needed for P47-4. Small change to the Part 45 page. |
| P47-9 | **Page:** `/site360/participant360/schedules` (house design), with a tab bar shared with Questionnaires. Study picker, list of entries with state, a builder with a live preview of the first windows ("Day 1: Tue 2 Dec, 18:00 to 23:59"), activate/end dialogs with a reason and "What happens next". | O2 (inside Site360). |

## Not in this part
- Reminders by email (Phase 7), the site's missed-entry follow-up queue and compliance view (Phase 4), safety
  alerts (Phase 5), event-driven questionnaires that the participant starts themselves (later), randomization as an
  anchor (later, once Site360 records randomization).

## Steps
1. **SQL** `supabase/migrations/20261223000001_part47_p360_schedules.sql` (DEV first, then PROD):
   - `study_instrument_config` + schedule columns, state, reasons, audit; `participant_activities` + `schedule_id`,
     `occurrence`, `missing_at`, `cancelled_at`, `cancel_reason`; unique (participant, schedule, occurrence).
   - Functions: `p360_save_schedule` (draft), `p360_activate_schedule` / `p360_end_schedule` (Investigator/PI,
     reason), `p360_build_windows(participant)`, `p360_cancel_windows(participant, reason)`, `p360_close_windows()`.
   - Trigger on `participants` (after update of status, enrolled_at; after insert) → build or cancel.
   - `p360_submit_response`: accept an offline entry for a window already marked missing (P47-6).
   - RLS read for staff (study access) and participants (own windows); no direct writes.
   - `create extension pg_cron`; job `p360-close-windows` every 15 minutes.
2. **Shared rules** `lib/p360/schedule.ts`: window times for a schedule (with time zones and daylight saving), burden
   per week, plain-English summary. The database uses the same rules; shared test cases run against both.
3. **API** `app/api/v1/p360/schedules/...`: list by study, save draft, activate, end, preview windows.
4. **Page** `app/site360/participant360/schedules/page.tsx` + tab bar on both Participant360 pages.
5. **Portal**: open/closed by the clock (P47-5); "Missed" label; activation page sends the time zone (P47-8).
6. **Tests:** unit (window times across daylight saving in New York and Madrid, burden, no overlap); integration on
   DEV (enrol creates windows; withdraw cancels only unanswered future/open windows; close marks missing; offline
   sync within 72 h completes a missed window; Coordinator can't activate; active entry can't change; a second
   enrolment change doesn't duplicate windows); e2e (PI activates a schedule, a participant enrolled in Site360 sees
   today's window open, answers it).

## What changes and impact
- **Database:** new columns on two Participant360 tables, new functions, one trigger on the shared `participants`
  table (it only calls a Participant360 function and never changes the participant row), and pg_cron switched on.
  PROD has no schedules or windows, so nothing to convert.
- **Site360:** one more Participant360 page; the participants screen itself is unchanged.
- **Participants:** their portal shows real windows that open and close on time.
- **Risk to watch:** the trigger means a status change in Site360 now also creates or cancels diary windows. That is
  the intent (D04), and it is covered by tests.
