# Part 43 — Admin Console rebuild (/admin, then /site360/admin)

Owner asked 2026-11-05, after a new client (org "Bridge", user drsushma2717@gmail.com, study Bsk2717) signed up and
did not appear in /admin. Review findings and PROD numbers are in the "Why" section. All six steps are planned
together; step A ships on its own first because it fixes what the owner can't see.

## Why (review, 2026-11-05, PROD read-only)

- The page reads tables from the browser with the admin's own session. Row-level security on `organizations`,
  `user_roles`, `studies`, `documents` and `support_tickets` is "own org only", so the admin sees only org Jana.
  PROD: 33 orgs / 8 users / 20 studies / 28 docs / 2 tickets; the admin sees 1 / 3 / 6 / Jana's / Jana's.
  `demo_requests` and `signup_tokens` have `is_platform_admin()` policies, so those two panels are complete.
- Writes fail without telling you: ticket status and reply updates are refused for other orgs (the UPDATE policy is
  own-org) and the page doesn't check for errors.
- Ticket replies are one text column with lines added on, stamped with the browser's clock (Rule 10), on both
  the admin side (app/admin/page.tsx:156) and the client side (app/platform/page.tsx:2636).
- Admin actions have no reason and no audit entry. The exception: `user_roles` changes are already audited by the
  `zz_access_audit` trigger.
- The deactivate confirmation says "can no longer sign in". It only sets `user_roles.is_active=false`.
- Nothing links demo request → signup link → org. `signup_tokens` has no `demo_request_id` (Site360's table does).
- 27 of the 33 orgs have no users. Most are June 28–29 test entries (sgas, svgzb, ddsa ×4, dfxh ×4…); 5 of them
  have a study but no users (St Cloud state university, kasikasfe, dh, rwqetrt, Mir Pharma).
- No notification for a new demo request or signup. The demo form inserts from the browser (app/book-demo/page.tsx:25).
- /site360/admin (697 lines) is a near-copy with the same problems.

## Design decisions

1. **Server API, not wider RLS.** New `/api/v1/admin/*` routes, each starting with `requirePlatformAdmin` and then
   using the service client. **Deliberate exception** to "no service-role reads of user data": the admin console is
   cross-tenant by definition, and access is limited to platform admins, returns only the listed columns, and every
   read is logged (decision 3). Adding `is_platform_admin()` SELECT policies to tenant tables was rejected: it would
   give an admin browser session full read access to every tenant's rows.
2. **Admin actions are audited in the client's own audit chain** (`audit_trail`, `org_id` = the client org,
   `user_email` = the admin), so the client's audit export shows when support touched their data. A new helper
   `writeAdminAudit(targetOrgId, …)` uses the service client for the insert. A failed audit fails the request.
3. **Admin reads go to a new append-only `admin_access_log`**, not into `audit_trail` (a dashboard load would flood every
   client's chain). One row per API call: admin, route, target org (if any), server time.
4. **Ticket replies become rows** in `support_ticket_replies` (server `now()`, author, is_staff). The two existing
   tickets' text is split into rows by a one-off SQL step. The old `replies` column stays, read-only, never dropped.
5. **Test orgs are flagged, never deleted** (Rule 9): `organizations.is_test` plus who and when. The console hides them
   by default behind a "Show test orgs" toggle.
6. **Deactivation stays role-only**, with a required reason. The text becomes "loses access to all studies in
   <org>. Their login and history are kept." Turning off the login itself is out of scope.
7. TMF360 and Site360 stay separate (Rule 2): separate routes (`/admin/*` and `/admin/site360/*`), separate tables;
   only the UI components are shared.

## SQL (Rule 6: DEV first, confirm, then PROD) — `supabase/migrations/2026110600000x_part43_admin_console.sql`

| # | Change | Step |
|---|---|---|
| 1 | `admin_access_log` (id, admin_email, route, target_org_id, created_at default now()). RLS on; SELECT only for `is_platform_admin()`; no UPDATE/DELETE policy; insert by service role only. | A |
| 2 | `support_ticket_replies` (id, ticket_id → support_tickets, org_id, author_id, author_email, is_staff bool, body text, created_at default now()). RLS: own org read and insert (is_staff forced false); no update/delete. | B |
| 3 | ~~Copy existing `support_tickets.replies` text into rows~~ **Changed in build:** the old text is NOT split into rows (each row needs a real author and server time; the old stamps were the browser's). It stays read-only and is shown as "Earlier replies". Column comment marks it deprecated. | B |
| 3a | **Added in build:** `admin_deactivate_user_role()` (service role only). The existing "platform admin update" policy on `user_roles` can never match a row from an admin session (an UPDATE with WHERE also needs the own-org SELECT policies), so the old Deactivate button silently did nothing for other orgs. The function does the change and the audit entry in one transaction, and the access-audit trigger names the admin, not "system". | B |
| 4 | `signup_tokens.demo_request_id uuid null` → demo_requests; allow `demo_requests.status = 'Converted'`. | C |
| 5 | `organizations.is_test bool default false, marked_test_at timestamptz, marked_test_by text`. | D |
| 6 | Flagging the test orgs: a separate script, run only after the owner approves the list (step D). | D |

No changes to existing RLS policies.

## Step A — See every client (ship first, ~½ day)

API (`app/api/v1/admin/…`, all `requirePlatformAdmin` + log to `admin_access_log`):
- `GET /admin/overview`: counts (orgs, users, studies, documents, open tickets, pending demos), the 5 newest orgs, and open tickets.
- `GET /admin/orgs`: id, name, type, country, code, created_at, is_test, user count, study count, last activity.
- `GET /admin/users`: user_id, email, full_name, role, org_id, org name, is_active, created_at, last sign-in
  (from `auth.users.last_sign_in_at`).
- `GET /admin/studies`: id, study_id, protocol, phase, status, sponsor, org_id, org name, created_at.
- `GET /admin/tickets`: tickets plus their replies.
UI: `loadAllData()` calls these with `apiFetch` instead of `supabase.from(...)`. Each panel gets loading, empty and error states.
Done when: Bridge, drsushma2717@gmail.com and Bsk2717 show up on PROD /admin.

## Step B — Admin actions that work and are audited (~1 day)

API:
- `POST /admin/tickets/:id/replies {body}`: writes a staff reply row and sets the ticket to In progress; audits "Support replied".
- `POST /admin/tickets/:id/status {status}`: Open / In progress / Resolved; audits the old → new value.
- `POST /admin/users/:userId/deactivate {orgId, reason}`: requires a reason; `zz_access_audit` records the change, plus a
  `writeAdminAudit` entry carrying the reason.
- `POST /admin/demos/:id/status {status, notes}`: (`demo_requests` already has admin policies; this moves it to the
  server for error handling.)
Client side (app/platform/page.tsx, support panel and query panel): new `GET/POST /api/v1/support-tickets/:id/replies`
for the client's own org. They read the rows, and fall back to the old text for tickets that have none.
UI: every action shows "What happens next:" and an inline error if it fails. Deactivate gets a reason field.

## Step C — Client detail page (~1 day)

- `GET /admin/orgs/:id`: the org's profile; users (role, active, last sign-in); studies (status, document count,
  last upload); tickets; and onboarding steps with server timestamps:
  demo requested → link sent → account created → org set up → first study → first document → first user invited.
- Clicking a client opens `/admin/clients/[id]`: its own page with the steps as a timeline.
- "Convert to Client" on a demo stores `demo_request_id` on the link and sets the demo to Converted. For past
  signups, the page matches demo → link by email.
- Storage used (from the documents' file sizes) shown on the page, as an early warning for Fix 11.

## Status (2026-11-05)
A, B, C, E, F built and deployed. **D dropped:** the owner purged all PROD test data instead
(docs/purge-record-2026-11-05.md), so there are no test organisations left to flag. F also moved the Site360 public
demo form to the server (POST /api/v1/site360/demo-requests, alert, abuse limits) and Site360 Convert to Client now
records the demo on the link. Site360 ticket replies stay as text lines (no Site360 client UI shows them) but are now
stamped by the server.

## Step D — Test org clean-up (DROPPED, see Status)

1. `GET /admin/orgs?candidates=test` lists orgs with no users, or an obviously junk name, with their study and
   document counts.
2. Owner reviews the list (it will be shown in the console). Nothing is changed until then.
3. `POST /admin/orgs/:id/mark-test {reason}` (single or bulk) sets `is_test`; audited in that org's chain.
4. Default views and counts exclude test orgs. The dashboard shows "N test orgs hidden".
Open question for the owner: the 5 orgs with a study but no users. Flag them as test, or keep them?

## Step E — Alerts for new demos and signups (~½ day)

- `POST /api/v1/demo-requests` (public, zod-validated, rate-limited per IP, honeypot field) does the insert server side
  and sends the owner an email through `sendEmail` (lib/email.ts). app/book-demo/page.tsx switches to it.
  The browser INSERT policy on `demo_requests` is then dropped (separate SQL, after the deploy).
- `lib/api/signupLinks.ts` and `lib/api/setup.ts` email the owner when an account is created and when an org is set up.
- A failed email never fails the client's request (logged only).
- Recipient comes from env `ADMIN_ALERT_EMAIL`, not hard-coded.

## Step F — Split the file and do the same for Site360 (~1½ days)

- `app/admin/page.tsx` becomes a shell plus components in `app/admin/`: `Dashboard.tsx`, `ClientsPanel.tsx`,
  `StudiesPanel.tsx`, `TicketsPanel.tsx`, `UsersPanel.tsx`, `SignupLinksPanel.tsx`, `DemosPanel.tsx`, shared `ui.tsx`
  (C tokens, table, badge). Typed rows, no `any`.
- `/site360/admin` uses the same components against `/api/v1/admin/site360/*` routes reading `sites`, `site_members`,
  `site360_demo_requests` and `site360_signup_tokens`, applying steps A–E to Site360. Never TMF360's tables.

## Tests

- Integration (DEV) `tests/integration/admin-console.test.ts`: a non-admin gets 403 on every `/admin/*` route; the admin
  sees an org they aren't a member of; every call writes an `admin_access_log` row; a reply is stamped with server time;
  deactivating needs a reason and writes to the client org's audit chain; mark-test never deletes; the public demo
  route rejects a filled honeypot.
- E2E `tests/e2e/admin-console.mjs`: sign in → Bridge visible → open client page → reply to a ticket → error banner
  when the API is down.
- Compliance agent before each commit; `npm run build` with zero errors.

## Order and shipping

A → push (today's fix) → B → C → D (owner reviews list) → E → F. Each step: DEV SQL → PROD SQL → code → build → local
wip commit; A, B+C, and E+F are pushed as three deploys. About 5 working days in total.

## Not in this part

- Admin MFA / step-up re-auth on admin actions (recommended next; Endogenix DD likely asks).
- Impersonating a client user ("view as").
- Turning off a user's login itself (auth ban).
