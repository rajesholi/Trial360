# Parts 55 to 60: Participant360 Phases 10 and 11, and the last gaps

Plan for everything left in `docs/participant360/plan.md` that needs no owner decision to build. Owner asked on
2026-11-26: build all pending, push at the end. Each part: SQL on DEV first, then code, tests, a local checkpoint
commit. PROD SQL and the push happen together at the end, after the owner says go.

Not in these parts (they wait for a decision or a client): SMS (O3), CDISC SDTM export (D25), site-provided devices
(D21), the "later ideas" list.

| Part | What | Decisions | Requirement |
|---|---|---|---|
| 55 | "At risk" flag from rules | D30 | PTP-47 (flag) |
| 56 | AI pre-visit brief, off by default | D28, D29, O7 | PTP-47 (brief) |
| 57 | First sign-in guide; per-questionnaire view period for past answers | D13, plan Phase 2 | PTP-42 |
| 58 | Personal reminder timing with a before/after check | D33 | PTP-48 |
| 59 | Read aloud, fixed text size per questionnaire, "my trend" | D34, D22, LIVE | PTP-48 |
| 60 | Adaptive questionnaires (CAT engine) | D32, O8 | PTP-48 |

## Part 55: "At risk" flag (rules, no AI)

**In plain English.** On the Follow-up page each participant gets a level: none, **Watch** or **At risk**, with the
reasons in words ("missed 3 in a row", "answers coming later each week"). Anyone can check the reasons against the
timeline. It is advice for the site team only; it changes nothing and the participant never sees it.

Signals (participants who are taking part only; looked at over the last 28 days):

| Signal | Points |
|---|---|
| Missed in a row: 2 | 2 |
| Missed in a row: 3 or more | 3 |
| Completed under 70% of closed windows in the last 14 days (at least 3 closed) | 2 |
| Entries getting later: average time into the window this week is 25 points of the window later than the week before (at least 2 entries each week) | 1 |
| No sync in 8 days (the existing flag) | 2 |
| 2 or more safety alerts in the last 14 days | 1 |
| 2 or more correction requests in the last 28 days | 1 |

Level: 0 to 1 none, 2 to 3 **Watch**, 4 or more **At risk**. Fixed in version 1 and written on the screen ("How
this is worked out"); per-study tuning later if a client asks. Machine learning only after several studies (D30).

Build: SQL function `p360_risk(p_study)` (read only, same access check as the overview); the follow-up API returns it;
Follow-up page: risk badge in the list, sort at-risk first, a summary card, reasons on the participant panel.
Tests: each signal on its own, levels, a withdrawn participant gets none, other organisation sees nothing.

## Part 56: AI pre-visit brief

**In plain English.** Before a visit or call, a coordinator can open a one-page summary of the participant's last
4 weeks: entries, missed windows, alerts, follow-ups, corrections and the risk reasons. Every line links to the
entry it came from. AI is **off** until an Investigator or PI switches it on for the site (stored per organisation: in Site360 the organisation is the site).

Rules (D28, D29):
- Only the participant code and coded answers are sent; never name, email, phone or date of birth. The input is
  built by one database function that has no access to those columns, and a test checks the request.
- Every brief is stored with its exact input, the model, prompt version, who asked and when; it can't be changed.
- Each line must cite at least one source id from the input; lines with unknown sources are dropped and counted.
- The AI reads only. It can't write to any participant table (the API uses the brief table only).
- Switching on asks the Investigator to confirm the AI terms (O7): a new go-live gate **G12** "Anthropic
  zero-data-retention or HIPAA terms in place before AI is used with real participants".

Build: `p360_ai_settings` (per organisation, audited switch), `p360_ai_briefs` (append-only), `p360_brief_input(participant)`;
`POST/GET /api/v1/p360/briefs`, `PUT /api/v1/p360/ai-settings`; the model call uses the replaceable runner in
`lib/api/ai.ts` so tests never call the API. Follow-up page: AI switch (Investigator/PI) and a "Pre-visit brief"
button on the participant panel; lines link to the timeline entry.

## Part 57: First sign-in guide and view period

- **Guide:** on first sign-in the portal shows 4 short screens (how entries work, windows and missed entries, the
  safety message, help and Settings), EN/ES, with Skip. Completion stored on `p360_accounts.guide_done_at` and
  audited. Reopen from Settings.
- **View period (D13):** each questionnaire version gets "Participants can see their past answers for N days"
  (0 to 90; default 7 for diaries, 0 for other questionnaires), frozen on publish. "My answers" shows only entries
  inside it; "Report a mistake" still follows the study's correction limit.

## Part 58: Personal reminder timing (D33)

- Study setting "Personal reminder timing" (off by default; Investigator/PI; audited).
- When on: after a participant's first 14 days with at least 5 completed entries, the "ready" reminder is sent at
  the participant's usual completion time (median local time of their last 14 days of entries) if that falls inside
  the window, at least 1 hour before it closes and outside quiet hours; otherwise at window start as now. Each
  reminder records whether personal timing was used.
- Check (Reports tab): completion within window for the 14 days before personal timing started vs after, per
  study, with a plain verdict ("better", "no change", "worse"). The Investigator switches it off if it doesn't help.

## Part 59: Read aloud, text size per questionnaire, my trend

- **Read aloud (D34):** a "Read aloud" button on each question reads the exact approved question and answer wording
  with the device's voice, in the participant's language. Per questionnaire version "Allow read aloud" (default on),
  frozen on publish.
- **Text size (D22):** per questionnaire version "Keep text size fixed" (default off). When on, the diary ignores the
  participant's text size so answers stay comparable; the rest of the portal still follows it.
- **My trend:** per questionnaire version "Show participants their trend" (default off; seeing trends can change
  answers). When on, "My answers" shows a small chart per number question over the view period.

## Part 60: Adaptive questionnaires (D32)

- Engine: graded response model, expected a posteriori score, next item by maximum information, stop at standard
  error 0.3 or 12 items (at least 4). T-score = 50 + 10 x theta. Pure TypeScript, run in the browser to pick the
  next question and **again on the server** at submit, which must reproduce the same sequence and score (otherwise
  refused). Score, standard error and items asked are stored with the response.
- Item banks are imported as FHIR Questionnaire JSON with IRT parameters in an extension. A synthetic sample bank is
  included for testing only.
- **No PROMIS content is shipped** until the HealthMeasures licence terms are confirmed (O8). The library records the
  licence like any other questionnaire.
- Tests: scoring against hand-computed values; server rejects a changed sequence; stop rules.

## Impact

- Database: new functions and a few new columns on Participant360 tables; three new tables (`p360_ai_settings`,
  `p360_ai_briefs`, none for risk). No TMF360, ISF or Site360 table changes.
- Participants: a first sign-in guide, read aloud, trend chart and adaptive questionnaires only where a study
  switches them on.
- Site teams: risk levels, pre-visit briefs (when AI is on), personal timing check.
- Validation: requirements PTP-42, 47, 48 move to Built; OQ and the accessibility run are re-done at the end.
