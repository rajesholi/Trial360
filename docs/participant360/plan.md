# Participant360 build plan

Status: **Draft 2026-11-25; Phases 0 to 3 built (Parts 45 to 47), Phase 4 in progress (Part 48). See Progress at the
end.** Decisions marked "Proposed" were made by
Claude from the research and need the owner's OK. Section 9 lists the decisions only the owner can make.

Research basis (local, not in git): `Participant360/supporting document/research/`
- `00 HOW ePRO AND PARTICIPANT MANAGEMENT WORK - basis for the tool.md` (how ePRO and site participant management work)
- `participant360-product/00 README - Participant360 product research.md` (regulation and evidence mapped to features)
- Source IDs used below: **R01** EMA 2023 computerised systems guideline (Annex 5 ePRO), **R02** MHRA 2018 data
  integrity, **R03** ICH E6(R3) Annex 2, **R04** FDA PFDD Guidance 4 (missing data), **R05** FDA 2009 PRO guidance,
  **R06** FDA PFDD Guidance 3, **FDA-eS** FDA 2013 eSource, **FDA-P11** FDA 2024 Part 11 Q&A, **FDA-DHT** FDA 2023
  DHT guidance, **FDA-DCT** FDA 2024 DCT guidance, **E6R3** ICH E6(R3) 2025, **eCOA-15** eCOA Consortium 2025 screen
  rules, **eCOA-18** eCOA UAT best practice 2022, **EDeD** event-driven diary best practice 2025, **DCR** eCOA data
  change best practice 2023 (to save by hand), **PROTECT** PRO-TECT 2025 alerts, **Basch** 2016/2017,
  **Stone** 2002, **Newton** 2022 BYOD, **Muehl** Muehlhausen 2015, **SWAT** York SMS reminders 2025,
  **Gamble** 2023 retention technology, **CTTI** 2020 patient and site perspectives, **SPIRIT-PRO** 2018,
  **LIVE** 2021 return of results, **Aiyeg** Aiyegbusi 2022 respondent burden.

---

## 0. The plan in plain English

- **What we are building:** an app where trial participants fill in their diaries and questionnaires at home, plus
  screens for the site team to see who is behind, who reported something worrying, and to act on it.
- **Order:** first make it safe and correct (Phases 0 to 9), then make it smart (Phases 10 and 11).
- **The safe part:** a participant can only start once the site marks them Enrolled. Each diary opens and closes on
  time, set by our server, not by the phone. Nothing a participant enters is ever changed or deleted; mistakes are fixed
  through a request the investigator approves, and the original stays visible. Worrying answers create an alert with a
  named person and a deadline. The site can download its own copy of all data at any time.
- **The smart part:** a one-page summary before each visit, a clear "at risk of dropping out" flag with its reasons,
  shorter questionnaires that adapt to each person, reminders at the time each person usually responds, and read-aloud.
- **Our edge:** Participant360 is part of the same platform as Site360 and the ISF. Enrolment starts the schedule by
  itself, a missed visit window can become a suggested protocol deviation, and the site's data copy files itself into
  the ISF. Standalone diary apps can't do this.
- **The one AI rule:** AI never writes, changes or scores participant data. It only reads and suggests, and a person
  confirms.
- **My recommendation:** approve the plan, start Phase 0 after the Endogenix response (due 2026-12-10), and keep
  real participants out until the Phase 9 checks pass.

## 1. What Participant360 is (and is not)

**Is:** the participant's side of a trial plus the site tools that keep it safe. A participant signs in, sees what is
due, completes diaries and questionnaires inside their windows, gets reminders, and sees their own history. The site
team sees who is behind, who reported something worrying, and acts on it with a record of what they did.

**Is not (version 1):**
- not the site's participant register or screening log (that is Site360's job; see P360-D03),
- not eConsent (separate future module),
- not a validated endpoint system for pivotal trials on day one (see P360-D02),
- not remote drug dispensing (only the participant's receipt and dosing diary come later, Phase 10).

**Who it is for first:** sites and small sponsors/CROs running investigator-initiated, academic and early-phase studies
that today use paper diaries or a spreadsheet. This is where TMF360's first clients are and where a big eCOA vendor is
too expensive.

## 2. Where we start (checked 2026-11-25)

| Area | Today | Problem |
|---|---|---|
| Portal | `app/participant360/page.tsx` (864 lines), `diary/page.tsx` (392), `login/page.tsx` (270). EN/ES strings, text size, high contrast. | Good participant-facing shell. Much of the dashboard is display only. |
| Tables (11) | `participants`, `instruments`, `instrument_versions`, `instrument_items`, `study_instrument_config`, `participant_activities`, `participant_responses`, `participant_response_corrections`, `participant_notifications`, `participant_journey_stages`, `participant_preferences` | Sensible start. Created before migrations were tracked (only in `supabase/schema/prod_baseline_2026-10-03.sql`). |
| Writes | Diary writes `participant_responses` straight from the browser. | Rule: server-side writes. Browser sets `clock_integrity_status: 'trusted'` itself, so that column means nothing. |
| Server stamps | Trigger `participant_responses_stamp` sets `received_at_server`, `created_at`, `sync_delay_seconds` (migration 20261201000001). | Good, keep. |
| Activities | Only created by `scripts/seed-marketing-demo.mjs`. | **No scheduler.** A real study can't run. |
| Windows | `window_start` / `window_end` columns exist. | No server check that an entry is inside its window; no "missing" at close. |
| Sign-in | Participant row matched by sign-in email (`participant_self_ids()`). | No invitation, no link to enrolment status, any email typo breaks it. |
| Site side | Site360 inserts `participants` (status `screening`) and counts enrolled. | **No site tools for ePRO:** no compliance view, no alerts, no missed-entry follow-up, no corrections review, no export. |
| Audit | None specific to Participant360. | Needed for every participant data change (FDA-P11, R01). |
| Validation | Participant360 is out of scope in `docs/validation/validation-plan.md`. | Must have its own requirements and OQ before real participant data. |

## 3. Module boundary (scope rule)

Same pattern as the ISF (`docs/isf/plan.md`).

- **Participant360 owns:** `app/participant360/**` (participant portal), `app/site360/participant360/**` (site
  console, its own full page like the ISF), routes under `/api/v1/p360/**`, cron routes `/api/cron/p360-*`, tables
  `instrument*`, `study_instrument_config`, `participant_*` (all except `participants`), new tables prefixed `p360_`,
  tests and scripts named `p360-*`, docs in `docs/participant360/`.
- **Reads only:** `participants` (identity, site, study, status, enrolled_at, withdrawn_at), `studies`, `sites`,
  `organizations`, `user_roles`, `study_members`. It never writes `participants` except through one database function
  that Site360 calls (P360-D04).
- **Never touches:** TMF360 tables or pages (Rule 2), ISF tables, other Site360 tables. The only exceptions are the
  links in D31 (suggested protocol deviation, filing the investigator copy into the ISF), and each one goes through a
  single database function owned by Site360 or the ISF, never a direct table write.

## 4. Decisions

| # | Decision | Why (source) | State |
|---|---|---|---|
| P360-D01 | Version 1 serves **site-run and small-sponsor studies**: diaries, questionnaires, reminders, safety alerts, site follow-up. | Market gap; first clients are small. | Proposed |
| P360-D02 | Built to GxP rules from the start (server timestamps, append-only, audit trail, soft delete), but **not called "validated" for primary endpoints** until a validation run (Phase 9) and a study-level UAT are done. | eCOA-18, FDA-P11, R01 | Proposed |
| P360-D03 | **Site360 owns the participant register** (statuses Lead → Prescreened → Consented → Screening → Screen fail/Enrolled → Active → Completed/Withdrawn/Lost to follow-up, with required reason codes). Participant360 reads it. | Avoid two registers; research Part B. | Proposed |
| P360-D04 | **Status gate:** a participant gets a Participant360 account and a schedule **only when status becomes Enrolled** (or Randomized). Withdrawn or Completed closes open windows and stops reminders; data already entered stays. | Coursework dependency 7; research A3 step 7. | Proposed |
| P360-D05 | **Invitation sign-in:** the site sends an invite; the participant sets a password from a single-use, time-limited link; the account is bound to `participants.id`, not to an email match. Email change goes through the site. | Identity is ALCOA "attributable"; FDA-eS (participant is the data originator). | Proposed |
| P360-D06 | **All writes go through `/api/v1/p360/*` or database functions.** No browser writes. The server decides window status, clock integrity, duplicates. | Rules 9 and 10; R01. | Proposed |
| P360-D07 | **Instrument library is versioned and frozen on publish.** A published version can't change; edits create a new version. Each instrument records the copyright owner, licence reference and allowed languages. | R06, eCOA-15, research A3 step 2. | Proposed |
| P360-D08 | **Screen rules for every questionnaire** (built into the renderer, not optional): no pre-selected answers; no auto-advance; Back allowed; final review-and-submit screen; one question per screen on phones; progress bar; required answer or recorded deliberate skip; range and logic checks; branching automatic. | eCOA-15 | Proposed |
| P360-D09 | **Schedule anchored to enrolment date**, generated by the server from the study configuration. Each activity has open, due, close times in the participant's time zone. Moving a visit does not move diary windows. | Coursework slide 5; R05 (no back-fill). | Proposed |
| P360-D10 | **One submission per window. Locked until it opens. "Missing" is set by the server at close**, never by the browser. Late entries after close are refused (unless the study allows a grace period, recorded per instrument). | Stone (paper back-fill); R05; R01 "time travel" checks. | Proposed |
| P360-D11 | **Clock integrity decided on the server:** compare device time with server time; flag entries whose device time is in the future, before enrolment, or far from receipt. Offline entries are accepted with their device time and the delay recorded. | R01 (time travel checks); existing `sync_delay_seconds`. | Proposed |
| P360-D12 | **Responses are append-only.** Corrections are a **data clarification request (DCR)**: raised by the participant or by site staff with a source note (phone note, email), reason required, approved by the investigator or delegate; original stays visible next to the correction; time limit per study. | R01 Annex 5 p.41–42; DCR; FDA-P11. | Proposed |
| P360-D13 | **Participants can see their own past entries** for a "view period" set per instrument (default: last 7 days for diaries; none for questionnaires that would bias answers). | R01; LIVE (wanted by patients, no outcome harm). | Proposed |
| P360-D14 | **Safety alerts:** each instrument version can carry alert rules (thresholds on items). A response that meets a rule creates an alert with an owner, a deadline (default same business day), acknowledgement, escalation to a named backup if not acknowledged in N hours (default 4), outcome and closure. Every alert screen tells the participant this is not monitored in real time and to call emergency services if urgent. Rules are narrow by default. | R03 (safety info to investigator in time to act); FDA-DCT; PROTECT (alert fatigue); Basch. | Proposed |
| P360-D15 | **Missed entries become tasks:** every missing window creates a follow-up item for the site with a required reason code (forgot, technical problem, felt unwell, withdrew, other). N misses in a row (default 3) flags the participant for PI review. | R04, SPIRIT-PRO (limit avoidable missing data); coursework slide 5. | Proposed |
| P360-D16 | **"No sync in N days" flag** (default 8) per participant, separate from missed entries, so a broken phone is not treated as non-adherence. | Coursework slide 7 (top risk); FDA-DHT (device alerts). | Proposed |
| P360-D17 | **Reminders: email first (Resend, already in use), SMS later** once an SMS provider is chosen (owner decision O3). Reminders are timed to the window (open, due) and limited per day. Delivery is recorded. Reminders are not the main control; detection and follow-up are. | SWAT (small effect); R01 (calendar with reminders). | Proposed |
| P360-D18 | **Investigator certified copy:** the site can download its own participants' full data and audit trail at any time, directly, without going through the sponsor. | R01 ("sponsor must not have exclusive control"); FDA-eS. | Proposed |
| P360-D19 | **Audit trail:** `p360_audit_trail`, hash-chained and append-only like `isf_audit_trail`, records every create, correction, status change, alert action, config change and export: who, what, when, why. Visible per data point and exportable. | FDA-P11, R01, R02. | Proposed |
| P360-D20 | **Access:** participants see only their own data. Site staff see only their site's participants, by role: Coordinator (follow-up, alerts, DCR raise), Investigator/PI and named delegates (alert decisions, DCR approval), Data manager (exports, read-only). Sponsor/CRO users see de-identified data only (participant code, no name/email/phone). | E6R3 (delegation); privacy; R01. | Proposed |
| P360-D21 | **Device policy:** participant's own phone or computer (web app, works offline) by default; a site-provided device is recorded with an asset tag. Device replacement keeps one participant record; entries carry a device identifier so data from several devices merges with traceability. | Newton (BYOD equivalent); R01 (device loss and merge). | Proposed |
| P360-D22 | **Accessibility and language:** EN/ES now, more languages only from approved translations; text size and high contrast kept; WCAG 2.2 AA for the shell; for questionnaire screens, zoom and layout are fixed per instrument so answers stay comparable. Offer a paper or site-entered fallback, recorded as "site-entered on behalf of" with reason. | R03 (offer alternatives); Muehl; coursework slide 6 (Participant B). | Proposed |
| P360-D23 | **Burden limit:** the study builder shows estimated minutes per week per participant and warns above a set limit. | Aiyeg (17–41% avoidable missing data); research B3 (burden drives dropout). | Proposed |
| P360-D24 | **KPIs** shown on the site console: completion within window by week, missed-entry follow-up within 2 business days, alert to contact time, no-sync count, DCR turnaround, reminder delivery rate. | Coursework slide 13; research A5. | Proposed |
| P360-D25 | **Data out:** CSV export per study (codes only) first; CDISC SDTM QS format later. | CDISC QRS; sponsor submission needs. | Proposed |
| P360-D26 | **Look:** the house design in `docs/design-system.md` for the site console; the participant portal keeps its calmer, larger-type layout but uses the same tokens. | House design rule (2026-11-23). | Proposed |
| P360-D27 | No fixed dates. Each phase ships when its tests pass. | Same as ISF. | Proposed |
| P360-D28 | **AI rule:** AI never writes, changes or scores participant data, and never asks the scored questions of a questionnaire. It only reads and suggests; a person confirms; every AI output is stored with its inputs, model and time (same as TMF360 AI provenance). AI is off until the site switches it on. | R06 and eCOA-15 (wording is part of the instrument); Chat-ePRO 2024 is a small pilot only. | Proposed |
| P360-D29 | **Pre-visit brief:** before a visit or call, the coordinator can open a one-page AI summary of the participant's recent entries, missed windows, alerts and trend changes. Every line links to the entry it came from. Only participant codes and answers are sent to the AI, never names, emails or phones. | Research B4 (coordinator time is the scarcest resource). | Proposed |
| P360-D30 | **"At risk" flag, rules first:** a score from signals anyone can check (missed in a row, entries getting later each week, no sync, number of alerts, number of correction requests), shown with its reasons. Machine learning only after several studies give real outcome data to learn from. | Research B3 (dropout); ML dropout prediction for ePRO is still early. | Proposed |
| P360-D31 | **Links to Site360 and the ISF (site side only):** Site360 enrolment starts the schedule (D04); a missed window that breaks the protocol creates a *suggested* protocol deviation in Site360 that staff confirm or dismiss; the investigator copy (D18) can be filed into the ISF with one click. Each link is one database function owned by the receiving module. TMF360 is never touched (Rule 2). | One platform, no re-typing; R01 (investigator copy). | Proposed |
| P360-D32 | **Adaptive questionnaires (optional per study):** support PROMIS item banks with adaptive testing (the app picks the next most useful question, so fewer questions are needed). Fixed short forms stay the default. | Aiyeg (burden); PROMIS CAT literature; weaker at scale extremes, so optional. | Proposed |
| P360-D33 | **Personal reminder timing:** after two weeks, send reminders at the time each participant usually completes entries; stop once done; measure whether completion improves and switch it off if it doesn't. | SWAT (fixed reminders have small effect). | Proposed |
| P360-D35 | **Questionnaires are stored as FHIR R4 Questionnaire JSON** (a supported subset), with our own renderer in the house design; import/export works with the NLM form builder. No third-party form-rendering package (smart-forms pulls in Material UI and ~30 packages). Detail: `docs/part46-plan.md`. | Portability to sponsors; house design; less to validate. | Proposed |
| P360-D34 | **Read aloud and better large-text mode:** questions can be read aloud by the device; new languages only from approved translations. | Coursework slide 6 (Participant B); R03 (offer alternatives). | Proposed |

## 5. Data model changes (summary)

Keep the 11 tables. Add migrations so they are tracked, then extend. Exact SQL is written per phase (SQL first on
DEV, then PROD).

| Table | Change |
|---|---|
| all existing | Add to migrations (`create table if not exists`), add standard columns where missing (`updated_at`, `deleted_at`, `deletion_reason`), RLS reviewed. |
| `instruments` | + `copyright_owner`, `licence_ref`, `licence_expires`, `languages`, `estimated_minutes`, `kind` (scheduled / event-driven) |
| `instrument_versions` | + `status` (draft / in UAT / published / retired), `view_period_days`, `grace_minutes`, `locked_at`; published = immutable (trigger) |
| `instrument_items` | + `skip_allowed`, `screen_group`; branching kept in `branching_rules_json` |
| `p360_alert_rules` (new) | instrument_version_id, item, operator, threshold, severity, message_en/es, active |
| `study_instrument_config` | + `anchor` (enrolment / randomization), `open_offset`, `due_offset`, `close_offset`, `repeat_every`, `repeat_count`, `reminder_plan`, `missed_in_a_row_flag`, `no_sync_days` |
| `participant_activities` | + `due_at`, `site_id`, `missing_at`, `missed_reason`, `followed_up_by/at`; status set by server only (scheduled / open / completed / missing / cancelled) |
| `participant_responses` | + `device_id`, `entered_by` (participant / site on behalf), `on_behalf_reason`; `clock_integrity_status` and `window_evaluation_result` set by server function |
| `participant_response_corrections` | becomes the DCR table: + `raised_by_type`, `source_note`, `approved_by`, `approved_at`, `decision_reason`; append-only |
| `p360_alerts` (new) | response_id, rule_id, participant, site, owner, due_at, acknowledged_by/at, escalated_to/at, outcome, closed_at |
| `p360_invites` (new) | participant_id, token hash, expires_at, used_at, sent_by |
| `p360_devices` (new) | participant_id, device_id, type (own / provided), asset_tag, first_seen, last_sync, retired_at |
| `participant_notifications` | + `activity_id`, `status` (queued / sent / delivered / failed), `provider_id` |
| `p360_audit_trail` (new) | hash-chained, append-only, no truncate (same pattern as `isf_audit_trail`) |
| `participants` (Site360) | only via `p360_enrolment_changed()` called by Site360 when status changes; Participant360 never edits it directly |

## 6. Phases

Each phase: SQL on DEV first → build → tests (unit, integration on DEV, e2e) → compliance check → local commit →
owner says push → PROD SQL → push.

### Phase 0: Foundations (no new features)
- Bring the 11 tables into migrations; confirm PROD row counts (expected 0 after the 2026-11-05 purge).
- `p360_audit_trail` + helper; `/api/v1/p360/*` route skeleton with auth and role checks.
- Move the diary write to `POST /api/v1/p360/responses`; server sets window result and clock integrity; remove
  browser writes. Remove the hard-coded `'trusted'`.
- Tests: participant can only see and write own data; responses can't be updated or deleted; server stamps.

### Phase 1: Study build (instrument library + schedule)
- Instrument library screens in the site console: create, version, items (with D08 screen rules), languages,
  copyright fields, alert rules, preview on phone size, burden estimate (D23).
- Study schedule config (D09): anchor, offsets, repeats, windows, reminders.
- Version states: draft → in UAT → published. UAT checklist per eCOA-18 (test scripts, device sizes, sign-off).
- Tests: published version can't change; preview equals live rendering.

### Phase 2: Enrolment gate and activation
- Site360 calls `p360_enrolment_changed()` on Enrolled / Withdrawn / Completed (D04). This is the only Site360 change.
- Invite flow (D05): invite email, single-use link, set password, short in-app training and acknowledgement.
- Preferences (language, reminder time, time zone, text size) set at activation.
- Tests: no account or schedule before Enrolled; withdrawn closes windows; expired invite refused.

### Phase 3: Scheduler, windows and capture
- `/api/cron/p360-schedule` (generate and open activities), `/api/cron/p360-close` (set missing at close).
- Renderer follows D08; one submission per window; locked before open; grace per instrument (D10).
- Offline queue kept, with server-side clock checks (D11); device record (D21).
- Participant history view with view period (D13).
- Tests: window boundaries in several time zones and across daylight saving; duplicate submit; offline replay; future
  device time flagged.

### Phase 4: Site console (follow-up)
- New full page `app/site360/participant360` (house design): participant list with status, last sync, completion;
  missed-entry queue with reason codes and outreach record (D15); no-sync flag (D16); participant detail with timeline
  and all entries.
- Site-entered-on-behalf entry with reason (D22).
- Missed window that breaks the protocol → suggested protocol deviation in Site360, confirmed or dismissed by staff
  (D31).
- Tests: site staff see only their site; reason required to close a missed-entry task; a suggested deviation is never
  created as confirmed.

### Phase 5: Safety alerts
- Rule evaluation on submit; alert queue with owner, deadline, acknowledge, escalate after N hours to named backup
  (cron `p360-escalate`), outcome and closure (D14). Participant sees the emergency message.
- Email notification to owner and backup; never include health data in the email body.
- Tests: rule fires on boundary values; unacknowledged alert escalates; closure needs outcome.

### Phase 6: Corrections (data clarification requests)
- Participant "this answer is wrong" request; site-raised DCR with source note; investigator approval; original and
  corrected values both shown; audit entry (D12). Read the JSCDM data-change paper before building.
- Tests: participant can't change data directly; approval needs the investigator role; original never altered.

### Phase 7: Reminders and messages
- Email reminders through Resend, timed to window open and due (D17); daily cap; quiet hours; delivery status.
- SMS after owner decision O3. Message templates approved per study (IRB) before use.
- Tests: no reminder after completion or withdrawal; delivery failure shows on the console.

### Phase 8: Data out and KPIs
- Investigator certified copy (D18): full data + audit trail for the site, downloaded directly, with checksum, and a
  one-click "file into the ISF" (D31).
- Study CSV export with participant codes only; CDISC QS export later (D25).
- KPI panel (D24).
- Tests: export matches database; sponsor export has no names, emails or phones.

### Phase 9: Validation and go-live gates
- Participant360 requirements list (URS) with IDs tracing to the D-numbers and sources; OQ test run report;
  traceability matrix, like `docs/validation/`.
- Privacy: privacy notice for participants, data processing terms, HIPAA business associate agreements with hosting
  and email vendors before any US identifiable participant data (owner decision O4).
- IRB pack: screenshots of every participant-facing screen and message in each language.
- Go-live only when all gates pass.

### Phase 10: Site intelligence (smart help for the site team)
- AI rule and settings first (D28): off by default, switched on per site, every output stored with inputs and model.
- Pre-visit brief (D29): one page, every line linked to its source entry, codes only sent to the AI.
- "At risk" flag with reasons (D30), shown on the participant list and the participant page.
- Tests: no names/emails/phones in AI requests; brief lines all link to real entries; flag reasons match the data;
  AI can't write to any participant table.

### Phase 11: Participant experience (less effort for participants)
- Personal reminder timing with a before/after completion check (D33).
- Read aloud and better large-text mode (D34).
- Adaptive PROMIS questionnaires as a per-study option (D32), after the licence terms are confirmed.
- Optional "my trend" view of the participant's own results (LIVE: wanted by patients, no harm shown).
- Tests: adaptive scores match the PROMIS reference scoring; read-aloud reads the exact approved wording.

### Later ideas (not committed; only when a client asks)
- Event-driven diary type (EDeD).
- Phone (IVR) mode, only with an equivalence argument (Muehl: lowest agreement for IVR).
- Remote dispensing: receipt confirmation, temperature indicator photo, dosing diary (coursework Activity 2).
- Wearables and connected devices such as Bluetooth BP cuffs (FDA-DHT: each device must be shown fit for purpose).
- Machine-learning dropout prediction, once several studies give real outcome data (D30).
- Chat-style help for participants, for help questions and a free-text "anything else?" box only, never for scored
  questions (D28).
- eConsent as its own module.

## 7. Requirement traceability (research → decision → phase)

| Research requirement | Source | Decision | Phase |
|---|---|---|---|
| Participant is the data originator; entries are source data | FDA-eS, FDA-P11, E6R3 | D05, D06, D19 | 0, 2 |
| Screen and question rules | eCOA-15 | D08 | 1, 3 |
| Instrument migration, owner permission, fit for purpose | R06, research A3 | D07 | 1 |
| UAT before go-live | eCOA-18 | D02, Phase 1 checklist | 1, 9 |
| Activation only after enrolment | research A3 step 7 | D04 | 2 |
| Entries only inside window; time-stamped; no back-fill | Stone, R05 | D09, D10 | 3 |
| "Time travel" checks | R01 | D11 | 3 |
| Participant views own past entries | R01, LIVE | D13 | 3 |
| Device alerts / silent failure detection | FDA-DHT | D16, D21 | 3, 4 |
| Device loss and data merge | R01 | D21 | 3 |
| Limit avoidable missing data; record reasons | R04, SPIRIT-PRO, Aiyeg | D15, D23 | 1, 4 |
| Safety info reaches investigator in time to act | R03, FDA-DCT, Basch | D14 | 5 |
| Narrow alert thresholds (alert fatigue) | PROTECT | D14 | 5 |
| Corrections without losing the original | R01, DCR, FDA-P11 | D12 | 6 |
| Calendar with reminders; reminders have small effect | R01, SWAT | D17 | 7 |
| Investigator independent copy | R01, FDA-eS | D18 | 8 |
| Audit trail visible and exportable | R01, R02, FDA-P11 | D19 | 0, 8 |
| Offer alternatives to digital | R03, coursework slide 6 | D22 | 4 |
| Involve patients and sites; minimise burden | CTTI, Gamble | D23, D26 | 1, 4 |
| Validation, privacy, IRB review | research C (not covered), FDA-P11 | D02, Phase 9 | 9 |
| AI must not alter instrument wording or data | R06, eCOA-15 | D28 | 10 |
| Coordinator workload | research B4 | D29, D30 | 10 |
| Retention: burden and dropout | research B3, Aiyeg | D30, D32 | 10, 11 |
| Reminders: small effect, so personalise and measure | SWAT | D33 | 11 |
| Investigator copy kept at the site | R01 | D31 | 8 |

## 8. Risks

| Risk | Control |
|---|---|
| A safety alert is missed | Owner + deadline + escalation + backup (D14); KPI alert-to-contact (D24); emergency message on screen. |
| Silent device failure looks like non-adherence | No-sync flag separate from missed entries (D16). |
| Real participant data before privacy terms are in place | Phase 9 gate; O4. |
| Questionnaire copyright breach | Licence fields required before publish (D07). |
| Two participant registers drift apart | Site360 owns the register; one function bridges (D03, D04). |
| Scope creep into a full eCOA vendor | Version 1 scope (D01, D02); "Later ideas" only on owner request. |
| AI summary is wrong or misses something | Every line links to its source; the coordinator still reads the entries; AI is a helper, not the record (D28, D29). |
| "At risk" flag unfairly labels a participant | Rules are visible with reasons; flag is for site staff only, never shown to the participant (D30). |
| Participant health data sent to an AI service | Codes and answers only, no identity fields; AI provider terms checked under O7 (D29). |
| Links to Site360/ISF break module isolation | One function per link, owned by the receiving module; TMF360 untouched (D31). |

## 9. Open decisions for the owner

| # | Question | Recommendation |
|---|---|---|
| O1 | Approve the version 1 scope (D01) and "not validated for primary endpoints until Phase 9" (D02)? | Yes. It's honest, and it matches the first clients. |
| O2 | Site console inside Site360 at `/site360/participant360` (like the ISF), or a separate login? | Inside Site360: site staff already sign in there. |
| O3 | SMS provider for reminders (cost per message, US/EU numbers). | Email only for version 1; decide SMS after the first study asks for it. |
| O4 | Hosting with HIPAA business associate agreements (Supabase HIPAA add-on, Vercel, Resend) before any US identifiable participant data. | Required before the first real participant; budget it now. Until then, demo and synthetic data only. |
| O5 | Is Participant360 sold to sites, sponsors, or both? | Sites first (through Site360); sponsors get de-identified exports. |
| O6 | Should Participant360 work start now, or after the TMF360 client-readiness work? | After the Endogenix due-diligence response (due 2026-12-10). Phase 0 can start any time. |
| O7 | Can participant answers (coded, no names) be sent to the Claude API for the pre-visit brief? | Yes, with coded data only and Anthropic's zero-data-retention or HIPAA-eligible terms in place before real participants. Until then, demo data only. |
| O8 | Add the PROMIS item banks (free for research use, terms to confirm for commercial software)? | Yes, but only after we read the HealthMeasures licence terms. Fixed short forms stay the default. |

## Progress

| Phase | State |
|---|---|
| Plan | Draft 2026-11-25; Phases 10 (site intelligence) and 11 (participant experience) and the Site360/ISF links added the same day |
| 0, 2 | Built: Part 45 (accounts, invites, activation, audit trail, server-side diary writes), live 2026-11-25. Site360 status changes (enrol, withdraw) added 2026-11-26 (Fix 19). In-app training at activation not built yet. |
| 1 | Built: Part 46 (questionnaire library, FHIR Questionnaire, versions, EN/ES) and Part 47 (schedules). UAT state with e-signature moves to Phase 9. |
| 3 | Built: Part 47 (windows at enrolment, open/close by the clock, missed by pg_cron, offline within 72 h, time zones), live 2026-11-26. Portal shows real data only (Fix 18). |
| 4 | Part 48 (follow-up page, missed-entry queue, PI flag and review, no-sync flag, timeline) and Part 49 (site entry on behalf, suggested deviations): built on DEV 2026-11-26. |
| 5 | Part 50 (safety alerts: study rules, owner/backup, escalation, email outbox, participant safety message): built on DEV 2026-11-26. |
| 6 | Part 51 (corrections as data change requests: participant "Report a mistake", staff request with source, Investigator decides, original kept): built on DEV 2026-11-26. |
| 7 | Part 52 (email reminders: study settings with approval reference, ready and closing reminders, quiet hours, daily limit, participant opt-out, Messages tab, site status): built on DEV 2026-11-26. SMS still waits for O3. |
| 8 | Part 53 (Reports tab: KPIs, study CSV with codes only, certified copy ZIP with checksums, every export audited): built on DEV 2026-11-26. Part 53b files the certified copy into the ISF (Draft record, checksum on both audit trails): built 2026-11-26. |
| 9 | Part 54 (validation pack: URS PTP-01 to 48, traceability, OQ PASS 227/227, go-live gates G1 to G11, draft privacy notice, IRB screenshot pack): built 2026-11-26. Owner gates G4, G6, G9, G11 and the WCAG review G5 are open, so real participants wait. |
| 10 | Part 55 (rules-first "at risk" flag with reasons) and Part 56 (AI pre-visit brief, per-organisation switch off by default, codes only, stored with input and model): built on DEV 2026-11-26. Real-participant AI use waits for gate G12 (O7). |
| 11 | Part 57 (first sign-in guide; view period per questionnaire, D13), Part 58 (personal reminder timing with before/after check), Part 59 (read aloud, fixed text size per questionnaire, my trend), Part 60 (adaptive questionnaires, CAT engine; synthetic sample bank only, PROMIS waits for O8): built on DEV 2026-11-26. Plan: `docs/part55-60-plan.md`. |
