# Part 65: Site360 participant page and participant management

Owner asked on 2026-12-05: "all the participants should open when clicked, and each participant should be managed
from their own page. Plan this before you build." Then: research participant management on the internet and add what
is needed. Research and every source: `docs/research/participant-management-research.md`.
Status: **65a and 65b LIVE (65b pushed 2026-12-06). 65c and 65d built and tested on DEV 2026-12-06, released with the
owner's "build all and push".** Found while testing 65a: an AE reported without an onset date was rejected by the
database and silently lost (empty date sent as ''); fixed, and save errors now show in the AE form.
Review changes (owner OK 2026-12-05): consent is captured when a participant is added, not at enrolment (consent comes
before any screening procedure); the screening and enrolment logs are for site staff roles only; re-consent is chosen
per participant by the site, never set for everyone.
Rule applied: required features only (memory). Required items are in 65a to 65d; the rest is parked below.

## In plain English

Today the Participants list is a table. Status changes and Participant360 invites work from the table, but there is
no page for one participant, consent is not tracked anywhere, the AE form does not say which participant had the AE,
and there is no screening or enrolment log. Part 65 gives each participant their own page and adds the records an
inspector asks for.

## What already exists (reused, not rebuilt)

- Status change with reason and audit: `POST /api/v1/site360/participants/status` (`site360_set_participant_status`).
- Participant360 invite and account: `app/site360/P360Invite.tsx`, `p360_accounts`, `p360_invites`.
- Diary timeline and PI review: `GET/POST /api/v1/p360/followups/participants/[id]` (`p360_participant_timeline`),
  the per-participant drawer in `app/site360/participant360/follow-up/page.tsx`.
- Tables already linked to a participant: `ae_reports`, `protocol_deviations`, `p360_alerts`, `ip_transactions`,
  `participant_activities`, `participant_responses`, `p360_followups`, `p360_pi_reviews`, `p360_audit_trail`;
  Site360 events in `site360_audit_trail` (entity `participant`).

## 65a: participant page and AE participant field (no database change)

- Address: `/site360/studies/<study>/participants/<participant>`. The study route is already a catch-all
  (`[[...panel]]`); `readLocation()` in `app/site360/page.tsx` learns the extra segment. Participants stays selected in
  the sidebar; a "‹ Participants" link goes back. Participant codes (and rows) on the list open the page.
- New component file `app/site360/ParticipantDetail.tsx` (page.tsx is already about 1,000 lines).
- Header: code, name, status pill with Change, Participant360 account with Invite / Resend, enrolled date, language,
  email, phone. Under it a strip of key facts: next diary window, open alerts, open AEs, last diary entry.
- Tabs (no Overview tab: the strip replaces it):
  1. **Diary & questionnaires**: every diary window (state, answered, follow-up) and the PI reviews. Changed while
     building: the diary tools (follow-up, site entry, corrections, PI review, AI brief) are not copied; "Open diary
     tools" opens Diary follow-up on this participant (`?participant=<uuid>`), so each action has one home.
  2. **Safety**: this participant's AEs, deviations and Participant360 alerts; "+ Report AE" with the participant
     filled in.
  3. **IP**: dispensed and returned for this participant; record a dispense or return (same API as IP & Supplies).
  4. **History**: Site360 and Participant360 events for this participant, read only, with who, when and why.
- AE form: a required **Participant** field. Older AEs without a participant show on no participant page.
- Logged as a numbered fix, not built here: the AE form inserts from the browser instead of through `/api/v1`.

## 65b: consent tracking and withdrawal type (database change, DEV first)

Required: ICH E6(R3) Appendix C (signed consent forms are essential records; the investigator confirms consent before
participation) and FDA 2008 withdrawal guidance.
- New table for consent records per participant: consent version (name and version date), date signed, person who
  took consent, language, re-consent flag and reason, notes. Standard columns, RLS by org and study, soft delete only,
  server timestamps, written through a database function with audit.
- **Consent tab** on the participant page: every consent signed, newest first; "Record consent"; "Needs re-consent"
  when the site marks a new consent version as approved, and a list on the Participants page of who still needs it.
- Consent comes before screening (screening tests are study procedures). "+ Enroll Participant" asks for the consent
  version and the date signed, and the participant is created with that first consent record (one database function).
  Any study activity dated before the consent date is flagged as a possible protocol deviation.
- Participants already on PROD (OIL01 to OIL03 on MH01) get their consent entered once; they keep their status.
- Re-consent: when a new consent version is approved, the site ticks which participants must re-consent (the IRB
  decides who; withdrawn or completed participants usually do not). Nobody is flagged automatically.
- **Withdrawal type** in the status change: "Stopped study treatment, still followed up", "Stopped follow-up visits,
  data kept", "Withdrew consent for further follow-up". The last one stops the Participant360 diary and reminders.
  Data collected before withdrawal stays (FDA 2008).
- Open questions before building: is the consent version picked from the ISF consent documents or typed in? (I
  recommend picking from ISF records in the consent section, so the version always matches the approved form.)
  **Owner 2026-12-06: picked from ISF consent records.**

### 65b build design (2026-12-06)
- **Where the form comes from**: ISF records under Blank Forms, `ISF_03.03.01-*` (Blank ICF, assent, addendum,
  parent permission...), status Approved, same site and study. The consent stores the ISF record id, its version number
  and a copy of its title, version and effective date, so a later ISF change never rewrites history. Signed forms
  (`ISF_03.02`) are not read.
- **Tables** `participant_consents` (form, signed date, who took consent, language, initial or re-consent + reason,
  notes, soft delete "entered in error" with reason) and `participant_reconsent_flags` (who must re-consent to which
  form version, why, resolved by which consent or cancelled with a reason). RLS: read with Site360 study access; no
  direct writes; a guard trigger refuses deletes and any change other than soft delete / resolve / cancel.
- **Functions** (security definer, staff check, audit via `p360_log`): `site360_add_participant` (participant + first
  consent in one step), `site360_record_consent` (first one is "initial", later ones are re-consent and need a reason;
  resolves matching flags), `site360_void_consent`, `site360_flag_reconsent` (ticked participants; ended ones refused),
  `site360_cancel_reconsent`, `site360_withdraw_participant`, `site360_consent_checks` (no consent; enrolled, IP or
  diary entries dated before the first consent).
- **Dates**: the signed date is a clinical fact typed by the site: not in the future (server date) and not before the
  form's effective date. Every record time is the server's.
- **Withdrawal types**: "Stopped study treatment, still followed up" and "Stopped visits, remote follow-up only" set the
  status to Follow-up (diary continues); "Withdrew consent for further follow-up" sets Withdrawn (diary windows
  cancelled, reminders stop, earlier data kept). New columns `participants.withdrawal_type`, `withdrawal_type_at`.
  The plain status change no longer offers Withdrawn; withdrawal has its own dialog.
- **Screens**: Consent tab on the participant page (history, Record consent, open re-consent, checks); "+ Enroll
  Participant" asks for the form, signed date and who took consent; on the Participants page a Consent column,
  a "Needs re-consent / No consent recorded" box and a "Re-consent" action (pick the form, tick participants, reason).
- Not changed (logged for later): the `participants` table still allows direct writes by org (older Participant360
  pages); a guard on status and withdrawal columns is a follow-up fix.

### 65b results (DEV, 2026-12-06)
- Migration `20270119000001_part65b_consent_tracking.sql` applied on DEV. Integration `site360-consent` 14/14 and
  `site360-participant-status` 9/9 (its withdrawal test now expects the new withdrawal route). Browser
  `tests/e2e/site360-consent.mjs` 16/16 (enroll with consent, list column, ask to re-consent, record re-consent,
  checks, withdrawal of consent, audit order); 65a browser test still passes. Unit 279/279, build and pre-commit pass.
- Signed date allows one day past the server's (UTC) date, so a site east of UTC can record a same-day consent.
- PROD after owner OK: dry run, apply, then the site enters the consent once for OIL01 to OIL03 (MH01); until then
  they show "No consent recorded" on the Participants page.

## 65c: screening log and enrolment log

Required: both are ICH E6(R3) Appendix C essential records. No new data.
- **Screening log**: everyone screened, with screening date, outcome and screen-failure reason.
- **Enrolment log / identification code list**: code, name, enrolment date, consent date. Contains names, so both
  logs are for site staff roles only (Site Coordinator, Investigator, Regulatory, System Administrator); sponsor or
  monitor roles cannot print or export them.
- Buttons on the Participants page: Print log (browser print or save as PDF), and CSV. Filing into the ISF is done by
  a person through normal ISF filing (as for the delegation log in Part 64a).

## 65d: edit participant details (database change, DEV first)

- Fix name, phone, language and email, with a required reason written to the audit trail.
- Email can be changed only before the Participant360 account is active (the login would not change with it).

Size: 65b is about half of Part 65 (table, database check, tests, PROD backfill); 65a, 65c and 65d are smaller.

### 65c results (2026-12-06)
- Migration `20270120000001_part65c_participant_logs.sql`: `site360_is_site_staff` (Site Coordinator, Investigator, PI,
  Regulatory, System Administrator of the site's own organisation), `site360_participant_log` (one row per participant:
  screening start = date added, first consent date, outcome Enrolled / Screen failed / Withdrew before enrolment /
  In screening, outcome date, screen-failure or withdrawal reason from the audit trail), `site360_log_participant_log`
  (every print and CSV export audited with row count and SHA-256). Changed from the plan: a small database change was
  needed so the staff-only rule holds in the database and the exports are audited.
- Route `GET /api/v1/site360/participant-logs` (print JSON or CSV with the formula guard); "Participant logs" card on
  the Participants page for staff roles. Integration `site360-participant-logs` 5/5 (a CRA on the study and another
  organisation get 403); browser `tests/e2e/site360-logs-edit.mjs` 9/9 with 65d.

### 65d results (2026-12-06)
- Migration `20270121000001_part65d_edit_participant.sql`: `site360_update_participant` (name, email, phone, language;
  reason required; nothing-changed refused; old and new values in the audit trail; email locked once the
  Participant360 login is active or disabled). Route `POST /api/v1/site360/participants/<id>/details`; "Edit details"
  on the participant page; History shows "Phone: old to new". Integration `site360-participant-edit` 4/4.

## Order and checks

65a → 65b → 65c → 65d; one push per step, after the owner checks it locally. SQL on DEV first, then PROD. Integration
tests on DEV for each database function; a browser e2e for the participant page. Local review runs against DEV, never
PROD (`.env.dev`).

## Parked (not required now)

- Eligibility checklist with PI sign-off before enrolment (recommended by audit groups, not by regulation; the most
  common audit finding). First candidate after Part 65.
- Visit schedule and visit windows (in window, out of window, missed): part of the CTMS plan and Part 64b to 64d.
- Participant stipends and travel refunds (needs a payment partner such as Greenphire ClinCard).
- Pre-screening and referral log.
- AI brief on the participant page (stays on Diary follow-up).
- "Link to participant" for older AEs.
