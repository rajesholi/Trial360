# Part 49: Participant360 entries made by the site, and suggested protocol deviations

Phase 4 (second half) of `docs/participant360/plan.md` (D22, D31). Follows Part 48 (follow-up page).
Status: **built on DEV 2026-11-26** (migration `20261226000001` on DEV only; tests pending the full run).

## In plain English

Two things a site needs once participants start missing diary entries:

1. **Enter on the participant's behalf.** Some participants fill in a paper diary, answer over the phone, or have no
   working phone. The coordinator types their answers in, using the same questionnaire screen the participant sees,
   and must say **why** (paper diary, phone interview, at a visit, no device) and **when the participant actually
   answered**. That time has to fall inside the window. The entry is marked "Entered by site" everywhere, with who
   typed it and when, so nobody mistakes it for the participant's own entry.
2. **Suggested protocol deviations.** For some questionnaires a missed entry breaks the protocol (for example the
   primary-endpoint diary). When setting up such a schedule, the site ticks **"A missed entry is a protocol
   deviation"**. Then every missed window creates a **suggested** deviation in Site360. A person must **confirm** it
   (it becomes a normal open deviation) or **dismiss** it with a reason. If the entry is completed after all (late
   offline sync or entered by the site), the suggestion is withdrawn automatically, with that reason recorded.

**My recommendation:** approve as written. Three choices I made:
1. **The answered-at time must be inside the window, but typing it in may happen later** (a paper diary is often
   brought to the next visit). The late typing is visible: "answered Tue 18:40, entered by site Fri 10:02".
2. **Suggestions never count as deviations until a person confirms them.** Site360's deviation count ignores
   suggested and dismissed ones. Nothing is created as "confirmed" automatically.
3. **The deviation tick box is set while the schedule is a draft**, like every other schedule setting. An active
   schedule can't change (Part 47 rule).

## Decisions

| # | Decision | Why |
|---|---|---|
| P49-1 | **Site entry** `p360_site_submit_response(window, answers, answered_at, source, note)`: Coordinator, Investigator or PI with access to the study; participant still taking part; window open now or missed (not completed, cancelled or upcoming); `answered_at` between window open and the earlier of window close and now; source = paper diary / phone interview / at a visit / no device / other (note required for other). Same answer checks as the participant's entry. | D22; ALCOA (attributable, contemporaneous source time kept). |
| P49-2 | **Recorded as** a normal response with `entry_source = 'site'`, `entered_by`, `site_source`, `site_note`; window result `site_entered`; audit "Diary answer entered by site" (who, source, answered at). The participant's own entries get `entry_source = 'participant'`. | Traceability; one response table. |
| P49-3 | **Schedule setting** `missed_is_deviation` (draft only), shown in the builder and on the schedule card. | D31. |
| P49-4 | **Suggestion:** when a window of such a schedule is marked missed, Site360's function `site360_suggest_deviation()` adds a `protocol_deviations` row: status **Suggested**, category "Missed diary entry", date = window date, participant, site, link to the window (one per window). | D31: each link is one function owned by the receiving module (Site360). |
| P49-5 | **Review:** `site360_review_deviation(id, confirm/dismiss, reason)`: Coordinator, Investigator or PI. Confirm → status **Open** (normal deviation), dismiss → **Dismissed**; reason required for dismiss; who/when stored on the row and in the audit trail. | Never created as confirmed (plan test). |
| P49-6 | **Withdrawn automatically** when the window is completed later: the suggestion becomes Dismissed with "Entry completed later". | No false deviations. |
| P49-7 | **Screens:** Follow-up page gets "Enter on behalf" (queue rows and timeline) with the questionnaire form, and a "Suggested deviations" section with Confirm / Dismiss. Timeline shows "Entered by site". Schedules builder gets the tick box. Site360's deviation count excludes Suggested and Dismissed. | O2. |

## Not in this part
- A full Site360 deviation register screen (list, edit, CAPA): Site360 has only the count today. Logged as a separate
  item for Site360.
- Spanish for the staff entry screen (staff screens are English; the questionnaire itself can be shown in English).

## Steps
1. **SQL** `supabase/migrations/20261226000001_part49_p360_site_entry.sql` (DEV first, then PROD):
   `participant_responses` + `entry_source`, `entered_by`, `site_source`, `site_note`;
   `study_instrument_config.missed_is_deviation`; `protocol_deviations` + `source_activity_id` (unique),
   `reviewed_by`, `reviewed_at`, `review_reason`; `p360_save_schedule` gains the setting;
   `p360_site_submit_response`; `site360_suggest_deviation`, `site360_withdraw_suggested_deviation`,
   `site360_review_deviation`; trigger on `participant_activities` (to missing → suggest; to completed → withdraw);
   `p360_participant_timeline` and the follow-up overview include site entries and suggestions.
2. **API:** `POST /api/v1/p360/followups/site-entry`, `GET/POST /api/v1/p360/followups/deviations`, schedules accept
   the setting.
3. **Screens:** as P49-7.
4. **Tests:** integration (site entry rules: time inside window, roles, reason, not for upcoming/cancelled/completed,
   answer checks, audit; suggestion created once, only for ticked schedules; confirm/dismiss rules; withdrawn on late
   completion; Site360 count) and e2e (coordinator enters a paper diary for a missed window; confirms one suggestion,
   dismisses another).

## What changes and impact
- **Database:** new columns on `participant_responses`, `study_instrument_config` and Site360's
  `protocol_deviations`; new functions and one trigger. Existing rows get defaults (participant entries, no setting).
- **Site360:** deviations can now be suggested by Participant360; the count shows confirmed ones only.
- **Participants:** nothing changes on their screens.
