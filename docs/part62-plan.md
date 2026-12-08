# Part 62: Site360 study pages that work (supplies, monitoring, safety, support)

Why: four Site360 study pages only look finished. IP & Supplies, Monitoring Visits and Payments are read-only lists
with no way to add anything; Safety Reporting can add an event but never follow it up or close it; the Support ticket
form sends nothing. A site trying them would think the product is broken. Owner said "go" 2026-11-27 for step 1.

Scope: Site360 only (rule 2). Payments stay read-only (a later part, see the end). The house design from Part 61 is used
for every new screen. Each step below is released on its own.

## What the check found (DEV and PROD, 2026-11-27)

1. **All four tables are empty on DEV and PROD** (`ip_inventory`, `monitoring_visits`, `monitoring_action_items`,
   `ae_reports`, `site360_support_tickets`: 0 rows). Changing them cannot affect client data.
2. **Supplies have no ledger.** `ip_inventory` is one row per item with an editable `quantity_on_site`. Drug
   accountability (ICH E6 4.6, 21 CFR 312.62(a)) needs every receipt, dispensing, return and destruction recorded with
   who, when and for which participant, and a balance that follows from those records.
3. **Hard delete is possible from the browser** on `ip_inventory`, `monitoring_visits` and `monitoring_action_items`
   (their "org isolation" policy is `ALL`). Rule 9 says never.
4. **Site360 has no general audit trail.** ISF and Participant360 have their own (`isf_audit_trail`,
   `p360_audit_trail`); `audit_trail` is TMF360's (rule 2).
5. **Support tickets are half built.** `site360_support_tickets` and the admin side (`/site360/admin`, replies, status)
   exist; the Site360 form has no state and its button does nothing.

## Decisions (recommended; owner to confirm)

- **D210 Site360 audit trail.** New append-only `site360_audit_trail` (who, when from the server, action, record,
  old and new value, reason; no update or delete for anyone). Every write in this part records an entry. Shown on the
  study's Audit Trail page next to the ISF entries.
- **D211 Accountability is a ledger.** New `ip_transactions`: Received, Dispensed (to a participant), Returned (from a
  participant), Returned to sponsor, Destroyed, Correction. The balance on `ip_inventory` is set only by the database
  from the ledger and can never go below zero. A mistake is fixed with a Correction entry and a reason, never by
  editing or deleting an entry. The date the event happened is entered by the user (it is a clinical date, like a
  visit date); the time it was recorded and the person come from the server (rule 10).
- **D212 No delete.** Delete is removed for site users on `ip_inventory`, `monitoring_visits`,
  `monitoring_action_items` and `ae_reports`. A visit is Cancelled with a reason; an action item is Closed with a
  resolution; an inventory item is Retired with a reason.
- **D213 All writes go through `/api/v1/site360/*` routes** (role check, zod validation, audit entry, server times),
  like New study and Study team.
- **D214 SAE clock.** For a serious event the site records when it became aware; the page shows "Report to sponsor by"
  (awareness + 24 h, ICH E2A / 21 CFR 312.64(b)) counting down, turning red when late, until "Sponsor notified" is
  recorded (server time). Follow-up entries are added, never edited.

## Build steps

### 62a: Site360 audit trail and drug accountability (IP & Supplies)
- SQL: `site360_audit_trail` (+ `site360_audit()` helper), `ip_transactions`, balance trigger and checks, delete
  removed on the four tables, RLS by organisation and study.
- Routes: add an item (name, lot, expiry, storage, unit), record a transaction, retire an item.
- Page: items with balance, expiry warnings, "Record" dialog per item (type, quantity, date, participant for
  dispensing and returns, notes, "What happens next"), full ledger per item, export as CSV for the monitor.

### 62b: Monitoring visits
- Routes: schedule a visit (type: Site initiation, Interim monitoring, Remote, Close-out; date; CRA name and email),
  confirm, record completed (actual date, summary), finalise the report, cancel with a reason; add action items to a
  visit, close an action item with a resolution (server time).
- Page: upcoming and past visits, open action items with due dates (overdue in red), visit detail.
  Dashboard "next monitoring visit" and "Monitoring visits done" then show real data.

**62b design (2026-12-07).** Checked first: `monitoring_visits` and `monitoring_action_items` have 0 rows on PROD and
DEV, no triggers, no check constraints; the browser can insert and update them (delete revoked in 62a). The dashboard
counts visits with status Completed or Report Finalized and shows the next one not yet done.
- D241 Both tables become read-only for users; writes go through `/api/v1/site360/monitoring` and security-definer
  functions (Site360 write roles) that stamp the person and server time and write `site360_audit_trail`. The site
  enters the visit and the CRA's findings itself (Q2: no CRA login).
- D242 Visit statuses: Scheduled → Confirmed → Completed → Report Finalized, or Cancelled (reason). Types: Site
  initiation, Interim monitoring, Remote monitoring, Close-out. Changing the date of a booked visit needs a reason.
  Completed needs the actual date (today or earlier) and a findings summary. Report Finalized needs the date the
  follow-up letter was received (not before the visit). Cancelled visits don't count on the dashboard.
- D243 Action items belong to a visit that isn't cancelled: description, priority (High, Medium, Low), due date, and
  an owner picked from the study team (same check as tasks, D231). Closed with a resolution (server time, person);
  reopened with a reason; never deleted. Overdue open items show in red, and on the Summary under Needs attention.
- Compliance review 2026-12-07 (PASS, no high): the audit now keeps the full notes and findings (they were cut to 300
  and 1000 characters, so a change late in the text could be hidden); the summary helper is not callable by users.
  Known choices: editing a visit's type, CRA or notes needs no reason (old and new values are logged; D242 asks
  for a reason only on a date change); cancelling a visit leaves its open action items open; reopening an item
  clears the resolution on the row (the earlier closure stays in the audit trail).

### 62c: Safety follow-up and the SAE clock
- SQL: `ae_reports` gets `awareness_at`, `sponsor_notified_at`, `sponsor_notified_by`; new `ae_followups`.
- Routes: update an event (severity, relatedness, outcome), add a follow-up, mark sponsor notified, close or reopen
  with a reason. Report date and closure date stay server-set (Fix 22 triggers).
- Page: event detail with follow-ups, the 24 h clock for SAEs, filter Open / Closed.

**62c design (2026-12-07, owner: "62c 62b complete 1 by 1").** Checked first: PROD has 0 `ae_reports` rows; the
browser can still insert and update them directly (policies `ALL`, delete revoked in 62a); the Fix 22 trigger sets
report date, reporter and resolved date.
- D235 `ae_reports` becomes read-only for users, like deviations (D220). Every write goes through
  `/api/v1/site360/safety` and security-definer functions that check site, study and write role, stamp who and when,
  and write `site360_audit_trail`. The Fix 22 trigger stays.
- D236 Statuses: Open, Closed, Voided (entered in error; never deleted). Edit only while Open, with a reason. Closing
  needs the outcome and a closing note; an SAE also needs "Sponsor notified" first. Reopening needs a reason.
- D237 SAE clock (the usual protocol and ICH E6 timeline; 21 CFR 312.64(b) says "immediately"): for a serious event the site enters when it became aware (a clinical
  time, like the onset date; not in the future). "Report to sponsor by" = awareness + 24 h, worked out by the database
  (generated column). "Sponsor notified" records when and how (email, phone, fax, EDC / safety portal, other), with an
  optional sponsor reference; the person and the time it was recorded come from the server. A correction needs a
  reason. The page counts down and turns red when late; late reports stay marked "late" after notification.
- D238 Seriousness criterion is required for an SAE (death, life-threatening, hospitalisation, disability, congenital
  anomaly, other important medical event). Outcome list: recovered, recovering, not recovered, recovered with
  sequelae, fatal, unknown.
- D239 Follow-ups: new append-only `ae_followups` (what was learned, person, server time). Added only to Open events.
- Compliance review 2026-12-07 fixes: the audit text names the participant, the full description, the narrative and
  the sponsor notification; once the sponsor was told, awareness can't move after that time; downgrading to a
  non-serious AE clears the notification (kept in the audit entry) so a later upgrade needs a new one.
- D240 The AE number is the site's own (sponsor numbering) or, left blank, the next AE-001 for the study at the site.
- Voided events don't count anywhere (dashboard, Summary, participant page). The Summary lists SAEs whose sponsor
  report is due or late under "Needs attention".

### 62d: Support tickets
- Route: create a ticket (subject, description, priority) for the signed-in site.
- Page: the form works, "What happens next", and a list of the site's tickets with the team's replies and status.

**62d result (2026-12-06, built on DEV; PROD migration and push wait for the owner's OK).**
- D213: migration `20270123000001_part62d_site360_support_tickets.sql`. Tickets are created only by
  `site360_create_ticket()`: org, site, person, time and status (Open) come from the server (Rule 10). The browser
  insert policy is removed. Priority, status, subject and description lengths are checked. At most 20 tickets per site
  per day. Any active user of a Site organisation can raise one (Auditors too); TMF360 users get 404 (Rule 2).
  Site users still read only their own organisation's tickets; replies and status stay with the platform admins.
- Route `POST /api/v1/site360/tickets` emails the support inbox (`alertAdmins`; a failed email never fails the ticket).
- Page `app/site360/SupportTickets.tsx` (Help > Support ticket): the form with inline checks and "What happens next",
  then the site's tickets with priority, status and replies, shown as "Trial360 support" (the staff email is hidden).
- Tests on DEV: integration `site360-support-tickets` 9/9 and `admin-site360` 7/7 (admin replies and status still
  work); e2e `tests/e2e/site360-support.mjs` 15/15; build, unit 279/279, pre-commit checks pass.
- Not in 62d (not required now): site users replying on a ticket (they send a new ticket or answer the email).

## Checks before each release
- SQL on DEV first, integration tests per step (role checks, server times, no delete, balance never negative,
  corrections need a reason, audit entry for every write), PROD dry run, then PROD.
- E2E per step in `tests/e2e/site360-workspace.mjs` style; build, pre-commit checks, unit tests.

## Questions for the owner (recommendation first)
- **Q1 Who records supplies?** Site Coordinators, Investigators and Pharmacist-type roles record; Auditors read only.
  *(Recommended. Today Site360 account roles are Site Coordinator, Investigator, Regulatory, Auditor: the first three
  record, Auditor reads.)*
- **Q2 Monitoring visits:** the site enters the visit and the CRA's findings itself (no CRA login in this part).
  *(Recommended. A CRA login is a separate access feature.)*
- **Q3 Order:** 62a, 62b, 62c, 62d. *(Recommended: accountability first, it is what a monitor checks first. 62d is
  small and can go out with 62a if you want a quick win.)*

## Noted, not in this part
- Payments and invoicing; temperature excursions for IP storage; kit/randomisation numbers from an IRT; a CRA login;
  filing the monitoring follow-up letter into the ISF automatically.
