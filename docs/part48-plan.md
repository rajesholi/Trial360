# Part 48: Participant360 site follow-up (missed entries, flags, participant detail)

Phase 4 (first half) of `docs/participant360/plan.md` (D15, D16, D24 in part, O2).
Status: **built on DEV 2026-11-26** (migration `20261225000001` on DEV only).

**Change from the plan while building:** the PI flag compares the review time with when the server *marked* the
latest window missed (not when the window closed), because a PI can only review misses that existed when they looked.

Phase 4 is split in two so each part stays small and fully tested:
- **Part 48 (this part):** the follow-up page, the missed-entry queue with reason codes, the "3 missed in a row" and
  "no sync" flags, PI review, and the participant detail timeline.
- **Part 49 (next):** an entry made by the site on the participant's behalf, with a reason (D22), and a *suggested*
  protocol deviation in Site360 when a missed window breaks the protocol (D31). Both change how answers are recorded,
  so they get their own part.

## In plain English

Since Part 47, a diary window that closes without an answer is marked **Missed**, but no site screen shows it. This
part gives the site team one page, **Participant360 → Follow-up**, that answers three questions every morning:

1. **Who needs a call?** Every missed entry waits in a queue until someone records why it was missed (forgot, technical
   problem, felt unwell, withdrew, other) and what they did (phoned, emailed, spoke at visit, could not reach).
2. **Who needs the PI?** A participant who missed **3 entries in a row** is flagged for PI review. The flag stays until
   an Investigator or PI records that they reviewed it.
3. **Whose phone may be broken?** A participant whose app hasn't contacted us for **8 days** (while they have entries
   due) gets a "No sync" flag, kept separate from missed entries, so a broken phone isn't treated as not taking part.

Clicking a participant opens their **timeline**: every window, whether it was done on time, late offline, or missed,
the answers, and the follow-up notes.

**My recommendation:** approve as written. Three choices I made, all low risk:
1. **A missed entry is closed by recording a reason, never deleted.** The window itself stays "Missed" forever (it is
   the true record); the follow-up is a separate, append-only note on it.
2. **"Last sync" = the later of the last time the app opened the participant's data and the last answer received.**
   Opening the portal already calls the server (Part 47), so this needs one new column and no extra traffic.
3. **Only an Investigator or PI can clear the "3 in a row" flag**, with a note. Coordinators see the flag and do the
   follow-up calls.

## Decisions

| # | Decision | Why |
|---|---|---|
| P48-1 | **Page** `/site360/participant360/follow-up` (house design), first tab before Questionnaires and Schedules. Study picker (same as Schedules). Top row: open follow-ups, flagged for PI, no sync, completion on time (last 4 weeks). Then the queue, then the participant list. | O2; D24 (first KPIs). |
| P48-2 | **Missed-entry queue:** every *missing* window of a participant who is still taking part (enrolled, active, randomized, follow-up) without a follow-up record. Oldest first, with age in business days; red after 2 business days. | D15; D24 (follow-up within 2 business days). |
| P48-3 | **Follow-up record** (`p360_followups`, one per missed window, append-only): reason code (forgot / technical problem / felt unwell / withdrew / other), contact method (phone / email / text / at visit / could not reach), note (required for "other" and "could not reach"), who, server time. Written only by `p360_record_followup()`; audited. Coordinators, Investigators, PIs. | D15; GxP: who/what/when/why. |
| P48-4 | **PI review flag:** 3 or more missed windows in a row (by window close time, ignoring cancelled) and no PI review after the latest of them. Cleared by `p360_record_pi_review()` (Investigator or PI only, note required, audited). A new miss after the review starts the count again. | D15. |
| P48-5 | **No-sync flag:** account active, at least one window closed in the last 8 days, and last sync older than 8 days. `p360_accounts.last_seen_at` is set by the server when the portal loads the participant's data. | D16. |
| P48-6 | **Participant list:** code, status, account (not invited / invited / active), last sync, on-time completion (completed in window ÷ windows closed), missed (open follow-ups / total), flags. Sorted with flagged participants first. | D15, D16, D24. |
| P48-7 | **Participant detail** (side panel): every window (date, questionnaire, status: done / done offline / missed / cancelled / upcoming / open now), answers for done windows, follow-up record for missed ones, PI reviews, and a "Record PI review" button when flagged. | Phase 4 "participant detail with timeline and all entries". |
| P48-8 | **Who sees it:** staff with access to the study (`site360_can_access_study`), same as the rest of Site360. Reads go through one function, `p360_followup_overview(study)`, so the rules for flags live in one place. | Agent isolation; one source of truth. |

## Not in this part
- Site-entered-on-behalf entries (D22) and suggested protocol deviations (D31): **Part 49**.
- KPIs that need later phases (alert to contact time, corrections turnaround, reminder delivery): Phases 5 to 7.
- Emails to staff about overdue follow-ups: with reminders (Phase 7).

## Steps
1. **SQL** `supabase/migrations/20261225000001_part48_p360_followup.sql` (DEV first, then PROD):
   - `p360_accounts.last_seen_at`; set in `p360_me()`.
   - Tables `p360_followups` (unique per activity) and `p360_pi_reviews`: RLS read for study staff, no direct writes,
     append-only guard.
   - Functions `p360_record_followup(activity, reason, method, note)`, `p360_record_pi_review(participant, note)`,
     `p360_followup_overview(study)` (one row per participant with counts, streak, last sync and flags),
     `p360_participant_timeline(participant)`.
2. **API** `app/api/v1/p360/followups/...`: overview by study, timeline by participant, record follow-up, record PI
   review.
3. **Page** `app/site360/participant360/follow-up/page.tsx`; Follow-up tab added to the tab bar.
4. **Tests:** integration on DEV (queue lists only missing windows of active participants; follow-up needs a reason
   and is one per window; "other" needs a note; streak of 3 flags, PI review clears, a new miss re-counts; a
   Coordinator can't record a PI review; no-sync flag; another organisation sees nothing; audit chain intact); e2e
   (coordinator records a follow-up, PI clears a flag, timeline shows answers and notes).

## What changes and impact
- **Database:** one new column on `p360_accounts`, two new Participant360 tables, four functions. Nothing changes in
  Site360's or TMF360's tables. PROD has no windows yet, so nothing to convert.
- **Site360:** a new Follow-up tab on the Participant360 pages. The rest of Site360 is unchanged.
- **Participants:** nothing visible changes; the portal now records when they last synced.
