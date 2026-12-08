# Part 50: Participant360 safety alerts

Phase 5 of `docs/participant360/plan.md` (D14). Status: **built on DEV 2026-11-26** (migration `20261227000001` on DEV only; integration 13/13, e2e pending).

## In plain English

Some diary answers need a person to look at them quickly, for example pain 9 out of 10, or "yes" to "Did you have
thoughts of harming yourself?". This part lets a study's Investigator or PI set **alert rules** ("pain 8 or more is
urgent"). When an answer meets a rule, the system:

1. creates an **alert** for the study's **alert owner**, with a **deadline**;
2. **emails** the owner straight away (participant code and study only, never the answers or any health data);
3. if nobody **acknowledges** it within the set hours (default 4), **escalates** to the named **backup** and emails them;
4. stays open until someone **closes** it with an **outcome** (for example "contacted, medical advice given") and a note.

The participant, after sending an answer that raised an alert, sees: "Your answers have been sent to your study team.
This portal is not watched all the time. If you feel unwell, call your study team. In an emergency, call your local
emergency number." (English and Spanish.)

**My recommendation:** approve as written. Three choices I made:
1. **Rules belong to the study, not the questionnaire version** (a change from D14). The same questionnaire is often
   used in several studies with different safety thresholds set by each protocol, and published versions are frozen.
   Only an Investigator or PI adds or retires a rule, with a reason; retired rules are kept for the audit trail.
2. **Emails go through an outbox.** Alerts and escalations are written by the database (so they never get lost), and a
   protected server route sends the emails. It runs right after an answer is saved
   and every 15 minutes from the database scheduler (needs one secret set at go-live; until then the daily job is the
   backstop and escalations still show on the page at once).
3. **Rules are narrow by default** (one question, one threshold each) to avoid alert fatigue (PROTECT).

## Decisions

| # | Decision | Why |
|---|---|---|
| P50-1 | **Alert settings per study:** owner (a Coordinator, Investigator or PI of the site), backup (another one), hours before escalation (1 to 24, default 4), hours to close (default 24). Set by an Investigator or PI; audited. With no owner set, every Investigator, PI and Coordinator with study access is emailed and the page warns. | D14. |
| P50-2 | **Rules per study:** published questionnaire version + question + test (`>=`, `<=`, `=` for numbers; equals for yes/no and choices) + value + level (**urgent** or **review**) + short label for staff. Investigator or PI adds or retires, with a reason. Rules apply to answers received after they were added. | D14; protocol-driven thresholds. |
| P50-3 | **Evaluation** in the database when an answer is saved (participant or site entry): one alert per answer per rule met. Hidden ("only ask if") questions with no answer never match. | Server-side, can't be skipped. |
| P50-4 | **Alert life:** Open → Acknowledged (who, when) → Closed (outcome: contacted, no action needed / contacted, advice given / referred for urgent care / adverse event reported in Site360 / could not reach, other; note required). Escalated is a flag on an open, unacknowledged alert, set by the 15-minute job. Nothing is deleted; every step audited. | D14; GxP. |
| P50-5 | **Emails** (outbox `p360_notifications`): new alert → owner (or all study staff), escalation → backup and owner. Body: study, participant code, level, deadline, link to the page. No answers, names or health data. Sent by `/api/cron/p360-alerts` (CRON_SECRET), retried up to 5 times, failures shown on the page. | Plan: "never include health data in the email body". |
| P50-6 | **Participant message** after an answer that raised an alert (EN/ES), in addition to the portal's standing safety note (Fix 18). | D14. |
| P50-7 | **Page** `/site360/participant360/alerts` (tab "Safety alerts", with a count in the Site360 sidebar link): open alerts first (urgent, escalated, time left), acknowledge, close with outcome; settings and rules sections for Investigators and PIs. | O2. |

## Not in this part
- SMS and phone alerts (owner decision O3). Alerts on "no answer" (missed entries are Part 48's follow-up queue).
- Linking a closed alert to a new adverse event record automatically (the outcome records that one was reported).

## Steps
1. **SQL** `supabase/migrations/20261227000001_part50_p360_alerts.sql` (DEV first, then PROD): tables
   `p360_alert_settings`, `p360_alert_rules`, `p360_alerts`, `p360_notifications` (RLS read for study staff, writes
   only through functions, append-only where needed); functions to save settings, add/retire rules, evaluate (trigger
   after insert on `participant_responses`), acknowledge, close, escalate (pg_cron every 15 minutes), claim and mark
   notifications; `p360_submit_response` and site entry return whether an alert was raised.
2. **Server:** `lib/p360/alertMail.ts` (sends pending notifications), `/api/cron/p360-alerts`, routes under
   `/api/v1/p360/alerts`.
3. **Screens:** alerts page and tab; participant done screen message.
4. **Tests:** integration (rule boundaries `>=`/`<=`/`=`, booleans and choices; hidden question doesn't match; only
   Investigator/PI edit rules and settings; acknowledge; close needs an outcome and note; escalation after N hours
   creates backup notifications once; emails contain no answers; another organisation sees nothing; audit chain);
   e2e (PI sets a rule, participant answer raises an alert, coordinator acknowledges and closes it).

## What changes and impact
- **Database:** four new Participant360 tables, functions, one trigger on `participant_responses`, one pg_cron job.
- **Site360:** a Safety alerts tab and sidebar count.
- **Participants:** a safety message after an answer that raised an alert.
- **Go-live step:** for 15-minute email sending, a secret is stored in Supabase Vault and the same value in Vercel
  (`P360_CRON_SECRET`); I'll ask before changing Vercel settings.
