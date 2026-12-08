# Part 52: Participant360 reminders and messages

Phase 7 of `docs/participant360/plan.md` (D17, D04, D22). Status: **built on DEV 2026-11-26** (migration `20261229000001` on DEV only; integration 12/12, e2e 15/15).
Sources: SWAT reminder trials (small effect: reminders help, but detection and follow-up are the main control);
EMA 2023 computerised systems guideline, Annex 5 (R01: calendar with reminders); FDA PRO guidance (no prompting that
could bias answers).

## In plain English

Participants get an **email** when a diary or questionnaire is ready to fill in, and a second one shortly before it
closes if they still haven't done it. Nothing is sent after they've done it, after they withdraw or finish the study,
or while their account is switched off.

The study team decides, per study:
- whether reminders are **on** (off until the wording is approved by the ethics committee or IRB),
- **when** the "it's closing soon" reminder goes out (default 2 hours before the window closes),
- **quiet hours** in the participant's own time zone (default 21:00 to 08:00): a reminder due then waits until the
  morning, or is skipped if the window has closed by then,
- a **daily limit** per participant (default 3).

The email says only "You have a study entry to complete" with a sign-in link. It never names the study, the
questionnaire or the condition, because a shared inbox or a lock-screen preview could reveal that the person is in a
study for a specific illness.

Each participant can switch email reminders off (and on again) in their portal **Settings**. Every reminder sent also
appears in the portal's **Messages** tab (today that tab is always empty). The site sees, on the Follow-up page, when
the last reminder went to each participant and whether sending failed, so a wrong email address is spotted early.

**My recommendation:** approve as written. Three choices I made:
1. **Fixed wording in version 1.** The standard text (English and Spanish) is built in, and the Investigator records
   the ethics or IRB approval (reference and date) before reminders can be switched on. Free editing of the wording
   comes later if a study's ethics committee requires its own text; it would need versioning and re-approval.
2. **Same outbox and timer as safety alerts (Part 50).** The database works out which reminders are due every 15
   minutes and queues them; the same protected route sends them. One timer, one secret at go-live.
3. **Email only** (owner decision O3). SMS needs a provider, cost per message and consent wording; it can use the
   same queue later. Personal reminder timing (D33) stays in Phase 11.

## Decisions

| # | Decision | Why |
|---|---|---|
| P52-1 | **Study reminder settings** (on `p360_study_settings`): on/off, hours before close for the "closing soon" reminder (0 = none, 1 to 24, default 2), quiet hours start/end (participant's time zone, default 21:00 to 08:00), daily limit (1 to 10, default 3), ethics/IRB approval reference and date. Only an Investigator or PI changes them; switching on needs the approval reference; every change audited. | D17; templates approved per study. |
| P52-2 | **Which reminders:** "ready" when a window opens; "closing soon" N hours before it closes, only if no answer yet. One of each per window at most (unique per window and kind). Quiet hours move a reminder to the end of quiet hours if the window is still open then, else it is skipped (recorded as skipped, reason "quiet hours"). Over the daily limit (counted over the last 24 hours): skipped, reason "daily limit". A "ready" reminder more than 3 hours late (for example the sender was down) is skipped, reason "too late". Windows that opened before reminders were switched on get no "ready" reminder. | D17; no reminder storms. |
| P52-3 | **Never send** when the window is completed, cancelled or missed, the participant is not Enrolled/Randomized, the account is not active, or the participant switched reminders off. Checked when queued **and again just before sending**. | D04; plan test "no reminder after completion or withdrawal". |
| P52-4 | **Outbox:** the unused `participant_notifications` table (0 rows on DEV and PROD) becomes the reminder outbox: org, participant, window, kind, channel, scheduled for, status (pending, sending, sent, failed, skipped), attempts, skip/failure reason, sent at. Retried up to 5 times. No answers or health data stored. RLS: participant reads own, study staff read their study's; writes only through functions. | Reuse instead of a new table (as Part 51 did). |
| P52-5 | **Email content:** EN or ES by the participant's language; subject "You have a study entry to complete"; body: entry ready (or closes at TIME in their time zone), sign-in link, "Replies to this email are not read. To stop reminders, switch them off in Settings. If you have questions, contact your study team." (sites have no
phone number field yet). No study name, questionnaire name, condition or answers. | Privacy; FDA PRO (neutral prompt). |
| P52-6 | **Participant choice:** Settings toggle "Email reminders" (default on once the study switches them on); stored on `participant_preferences`; audited. | Consent and control. |
| P52-7 | **Messages tab** in the portal lists reminders sent (date, text), newest first. | Replaces an always-empty tab with real data (Fix 18 rule). |
| P52-8 | **Site console:** Follow-up page participant list shows "Last reminder" and a red "Reminders failing" badge after 2 failed sends in a row; timeline shows reminders per window (sent, skipped and why, failed). Investigators and PIs get a "Reminders" settings section on the Follow-up page. | Plan test "delivery failure shows on the console"; D24 reminder delivery rate later in KPIs. |

## Not in this part
- SMS and push notifications (O3). Bounce tracking through Resend webhooks (a send the API accepts counts as sent;
  bounces come later with the KPI panel, Phase 8).
- Study-specific wording and translations beyond EN/ES.
- Personal reminder timing (D33, Phase 11). Reminders for site visits.

## Steps
1. **SQL** `supabase/migrations/20261229000001_part52_p360_reminders.sql` (DEV first, then PROD): columns on
   `p360_study_settings`, `participant_preferences.reminders_off`, outbox columns on `participant_notifications` + RLS;
   functions to save settings, set the participant choice, queue due reminders (pg_cron every 15 minutes, with the
   Part 50 job), claim and mark (re-checking P52-3), list for the participant and per study for staff; timeline adds
   reminders per window.
2. **Server:** `lib/p360/reminderMail.ts`; `/api/cron/p360-alerts` also sends reminders; routes under
   `/api/v1/p360/reminders` (settings, participant choice, participant messages).
3. **Screens:** portal Settings toggle and Messages tab; Follow-up page reminders column, badge, timeline lines and
   settings section.
4. **Tests:** integration (queued at window open; "closing soon" only without an answer; nothing after completion,
   withdrawal, disabled account or opt-out, including at send time; quiet hours move or skip; daily limit; one per
   window and kind; switching on needs the approval reference; only Investigator/PI change settings; email has no
   study or questionnaire name; other organisation sees nothing; audit) and e2e (Investigator switches reminders on,
   a reminder is queued and sent, participant sees it in Messages and switches reminders off, the site sees the last
   reminder).

## What changes and impact
- **Database:** new columns on three existing Participant360 tables (one unused), functions, one more step in the
  15-minute job. No change to answers.
- **Site360:** reminder settings and status on the Follow-up page.
- **Participants:** reminder emails (only once a study switches them on), a Settings switch, and a real Messages tab.
- **Go-live:** nothing is sent on PROD until an Investigator switches reminders on for a study with an approval
  reference. Real sending every 15 minutes needs the Part 50 secret.
