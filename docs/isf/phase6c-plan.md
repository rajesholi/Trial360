# ISF Phase 6c: inspector and monitor link (plan)

Status: **Built and released 2026-11-27** (owner approved the three answers below as recommended). Migration
`20270108000001_isf_6c_inspection.sql` on DEV and PROD (dry run first); `scripts/isf-iq-check.sql` 12/12 on both.
Tests: integration `isf-inspection` 17/17, e2e `tests/e2e/isf-inspect.mjs` 30 checks; isf-index, isf-health,
isf-controls e2e and the ISF integration suites pass. The link carries its token in the `#fragment`
(`/site360/isf/inspect#t=…`), never in a query string, so it is not sent to servers or logs. Follows `docs/isf/plan.md` (ISF-D25, ISF-D26)
and the scope rule there: ISF-only tables, routes and pages; TMF360's inspection tables are not used.

## What it does, in one paragraph

The PI or ISF owner creates a time-limited, read-only link for one person outside the site: a sponsor or CRO
monitor doing remote review, an auditor, or a regulatory inspector. The visitor opens the link, enters a separate
access code and sees the ISF Index and the filed records in scope. They have no account. They can ask the site for a
document or a clarification. Every login, view, download and request is logged. The site can extend or end the link
at any time, and sees what was looked at.

## Reused from TMF360 (copied pattern, not shared data)

TMF360 Part 11a (`supabase/migrations/20261022000001_part11a_inspection.sql`, `lib/api/inspect.ts`, `app/inspect/`,
decisions D27-D31 in `docs/part11-plan.md`) is proven on PROD. The ISF builds its own copy of the same design:

| TMF360 | ISF 6c |
|---|---|
| `inspection_sessions`, `inspection_session_secrets` | `isf_inspection_sessions`, `isf_inspection_secrets` |
| `inspection_requests`, `inspection_activity` | `isf_inspection_requests`, `isf_inspection_activity` |
| `inspection_auth`, `inspection_in_scope`, `inspection_documents`, `inspection_log`, `inspection_request` | `isf_inspection_auth`, `isf_inspection_in_scope`, `isf_inspection_records`, `isf_inspection_index`, `isf_inspection_log`, `isf_inspection_request` |
| `/api/v1/inspect/*` | `/api/v1/isf/inspect/*` |
| `/inspect` portal | `/site360/isf/inspect` portal |

Shared helpers that are only **called**, never changed: `newSecrets`, `sha256`, `normaliseCode`, `watermarkPdf`
(lib/api/inspect.ts), the sign-in lockout and rate limit (lib/api/lockout.ts), `append_only()`.

## Decisions

| # | Decision | Why |
|---|---|---|
| ISF-D25 | (kept) Own tables. Secret link + access code, both stored as SHA-256 only. Time-limited (max 90 days, extendable), revocable, locked after 10 wrong codes. | Same proven design as TMF360. |
| ISF-D26 | (amended) Portal `/site360/isf/inspect`, routes `/api/v1/isf/inspect/*` check the session on every call. Logins, views, page time, searches go to the append-only `isf_inspection_activity`. Session created / extended / ended, every download and every request go to the hash-chained `isf_audit_trail` as well. | A remote review produces hundreds of page views; keeping them out of the ISF audit trail keeps it readable, while every event that changes or releases something is in it. |
| ISF-D27 | Who manages links: **PI** and **ISF owner** (Site Coordinator), the same people who manage the ISF Index. Ending or extending needs a reason. | ISF-D14. |
| ISF-D28 | Visitor type is recorded: **Monitor (sponsor/CRO)**, **Auditor**, **Regulatory inspector**. Same rights; it labels the log and the report. | Sites need to show who reviewed what, and why. |
| ISF-D29 | Scope: the whole ISF or chosen zones/sections. Default statuses: **Approved records only**; the site may tick "include records under review". Version history and the ISF audit trail are off by default, each can be switched on. | Monitors usually review approved records; inspectors may ask for history. |
| ISF-D30 | The visitor sees the **ISF Index** too: every placeholder with its state (Filed, Expected, Not Applicable with rationale and approver, Provided by Sponsor). | Inspectors check what is missing and why, not only what is filed. |
| ISF-D31 | Restricted sections (ISF_03.02 signed consent, ISF_13.04 unblinding): placeholders are listed, records are hidden, unless the PI includes them with a reason **and a password re-check** (isf_reauth_proofs). | Participant data leaves the site only on a signed decision (ISF Plan 8.3-8.4). |
| ISF-D32 | Downloads: **view only** (default), **watermarked PDF** (visitor's name, server time, session id on every page) or **original**. | TMF360 D28. |
| ISF-D33 | Requests: the visitor can ask for a document or a clarification. The site answers inside the ISF; an answer can attach a record and add it to the scope. Open requests show as a badge in the ISF menu. | Remote monitoring is mostly back-and-forth requests. |
| ISF-D34 | The link and the code are shown **once** to the site user. The system can email the **link only** to the visitor; the code is given separately (phone or a second email). Never both in one message. | One leaked email must not be enough to get in. |
| ISF-D35 | No AI anywhere in the portal. Works whether the ISF is open or closed (6b), so 6c does not wait for 6b. | TMF360 D29. |
| ISF-D36 | Look: the Trial360 OS design (`docs/design-system.md`), the same as Site360 and TMF360: Reddit Sans, house palette, rounded cards, pill buttons. The portal follows TMF360's inspector portal layout (tree left, records, full-screen viewer). | Owner 2026-11-23 (one design everywhere). Replaces ISF-D18 for new screens. |

## Screens

**ISF (site side): new menu item "Inspections"** under Records control.
- List of links: visitor, type, organisation, window, scope summary, status (Scheduled, Active, Ended, Expired,
  Locked), open requests.
- "New link" dialog: visitor name, email (optional), organisation, type, purpose, start and end, scope (whole ISF
  or zones/sections), statuses, history and audit trail switches, restricted sections (PI only, reason + password),
  download mode. "What happens next" line. After saving: the link and code shown once, with Copy buttons and
  "Email the link".
- One link's page: activity (what was opened, when, for how long), requests with Answer, Extend, End (reason).
  "Download activity report" (Excel), which is itself audited.

**Portal (visitor side): `/site360/isf/inspect?t=<token>`**
- Access code screen. Then: study, site, the visitor's own name and end time in the header.
- ISF Index tree with placeholder states; records list with search; full-screen viewer; "Ask the site" form;
  "My requests" with answers. View-only mode shows no download or print button.

## Build steps (each step: DEV first, tests, local commit; owner says push; PROD SQL; push)

1. Migration on DEV: 4 tables, RLS (site study members with ISF access read; no direct writes), append-only
   triggers, functions above, scope boundary in `isf_inspection_in_scope` reusing `isf_record_visible` /
   `isf_section_visible` logic for restricted sections.
2. Routes: site side `/api/v1/isf/index/:id/inspections` (list, create, extend, end, answer, activity export);
   visitor side `/api/v1/isf/inspect/session|index|records|records/:id|records/:id/file|requests`.
3. Site screens (Inspections panel), then the portal.
4. Tests: integration `isf-inspection` (link + code, wrong code x10 locks, expired, ended, out-of-scope record is 404,
   restricted section hidden until included with signature, view-only gives no file link, watermark, every download
   and request in `isf_audit_trail`); e2e `isf-inspect` (coordinator creates a link, visitor logs in, opens a record,
   asks for a document, coordinator answers with a record, visitor sees it, coordinator ends the link, visitor is
   refused). Existing ISF e2e and `scripts/isf-iq-check.sql` (add the 6c objects) still pass.
5. Release: PROD migration (dry run first), push, PROD ISF IQ check, open the portal on PROD with a real link.

No change to TMF360, other Site360 pages, or shared tables. No new environment variables.

## Questions for the owner (my recommendation first)

1. Should a monitor see records still **under review**, or approved only? **Recommend: approved only by default**,
   the site can tick to include.
2. Default download mode? **Recommend: view only**; the site can choose watermarked or original per link.
3. Email the link from the system (code given separately)? **Recommend: yes**, it saves the site a step and keeps
   the code out of the email.
