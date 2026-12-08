# Part 45: Participant360 sign-in and foundations

Status: **Draft 2026-11-25, waiting for the owner's go.** First build part of `docs/participant360/plan.md`
(its Phase 0 plus the sign-in half of Phase 2).

## In plain English

Today Participant360 is a real page connected to the database, but it doesn't feel like one:
- If you open `/participant360` without signing in, you see an empty page shell instead of the sign-in page.
- There's no way for a site to give a participant an account. Accounts only exist from the demo script.
- Sign-in finds the participant by matching email text, so a typo or a changed email breaks it.
- "Forgot password" sends a link, but there's no screen to set the new password.
- "Sign in without password" can create a login for **any** email address. Our check then signs that person out
  again, but the empty login is left behind.
- Diary answers are saved straight from the browser, which marks its own clock as "trusted".
- The messages on the dashboard are made up and typed into the code.
- The look is the old orange/navy style, not the house design.

This part fixes all of that. When it's done:
1. A site coordinator opens an Enrolled participant in Site360 and clicks **Invite to Participant360**.
2. The participant gets an email (English or Spanish) with a link that works once and expires in 7 days.
3. They set a password and land on their portal.
4. Next time they sign in with email and password, or with an emailed sign-in link. "Forgot password" works end to end.
5. Anyone not signed in is sent to the sign-in page.
6. Diary answers go through our server, which checks the time and the window.

**My recommendation:** build it in this order (steps below). It's the smallest piece that turns Participant360 into
something a site could actually use. Scheduler, alerts and the site screens come in the next parts.

## Decisions (with my recommendation)

| # | Question | Recommended |
|---|---|---|
| P45-1 | Where does the "Invite to Participant360" button live? | **In Site360's participant list**, only for Enrolled or Active participants. One small change to Site360; it calls a Participant360 route. |
| P45-2 | Keep "sign in without password" (emailed link)? | **Yes**, but only for people who already have an account (no new logins created). Older and less technical participants find it easier. |
| P45-3 | Two-step verification (MFA) for participants? | **No** for now. It adds burden and participants see only their own data. Staff keep MFA. |
| P45-4 | Link the login to the participant by email or by ID? | **By ID.** A new Participant360 table stores which login belongs to which participant. We don't change the shared `participants` table. |
| P45-5 | Restyle the sign-in page and portal to the house design? | **Yes, sign-in page now; portal pages in the next part.** Keep the larger text and calm layout. |
| P45-6 | Remove the made-up dashboard messages? | **Yes.** Show "No messages yet" until messages are built. |

## What changes

### Database (DEV first, then PROD only when you say)
- New `p360_accounts`: participant_id, auth_user_id, status (invited / active / disabled), invited_by, invited_at,
  activated_at, disabled_at, disabled_reason. Row-level security on: a participant reads only their own row; site staff
  read their site's rows.
- New `p360_invites`: participant_id, token hash (never the token itself), expires_at, used_at, sent_by, sent_at,
  language. Single use, 7 days.
- New `p360_audit_trail`: append-only, hash-chained, same pattern as `isf_audit_trail`. It records invite sent,
  account activated, sign-in link sent, password reset, account disabled, diary answer received.
- `participant_self_ids()` changes to look up `p360_accounts` by login ID, with a fallback to email matching only for
  accounts made before this part (removed in a later part).
- Bring the 11 existing Participant360 tables into tracked migrations (`create table if not exists`, no data change).
- Check the PROD row counts for Participant360 tables (expected 0 after the 2026-11-05 purge).

### Server routes (new, under `/api/v1/p360/`)
- `POST /invites`: site staff only, the participant must be Enrolled or Active and at their site. Sends the invite
  email through Resend. Writes an audit entry.
- `GET /invites/validate` and `POST /invites/accept`: checks the token, creates the login, sets the password, links it
  in `p360_accounts`, marks the invite used.
- `GET /me`: the signed-in participant's own record (replaces the email lookup in the browser).
- `POST /responses`: saves a diary answer. The server sets the received time, works out whether it is inside the window,
  flags device times in the future or before enrolment, and refuses a second answer for the same window.

### Pages
- `/participant360/login`: house design, English/Spanish toggle, email + password, emailed sign-in link (existing
  accounts only), working "Forgot password", plain-English errors, "What happens next" lines.
- `/participant360/activate?token=...` (new): set your password from the invite (rules shown as you type).
- `/participant360/reset` (new): set a new password after "Forgot password".
- `/participant360` and `/participant360/diary`: send signed-out visitors to the sign-in page; load data through
  `/me`; diary saves through `POST /responses`; fake messages removed.
- Site360 participant list: **Invite to Participant360** button with a status chip (Not invited, Invited, Active).

### Tests
- Unit: token hashing and expiry, window evaluation, clock checks, password rules.
- Integration on DEV: invite only for Enrolled at your own site; token single use and expiry; a participant sees only
  their own data; a second answer for the same window is refused; audit entries written; the sign-in link never
  creates a new login.
- E2E (browser): invite → activate → sign in → diary entry → sign out → forgot password → reset → sign in.

## Steps

1. SQL on DEV (tables, policies, function change, migrations for the 11 tables) and confirm.
2. Server routes + unit and integration tests.
3. Sign-in, activate and reset pages (house design).
4. Portal and diary wired to the new routes; redirect when signed out; fake messages removed.
5. Site360 invite button.
6. E2E test, compliance check, `npm run build`, local commit.
7. You review; then PROD SQL and push when you say.

## Not in this part
Scheduler and windows from the study set-up, missed-entry list, alerts, corrections, reminders, the site console and the
portal restyle beyond the sign-in pages. They follow in the next parts of `docs/participant360/plan.md`.
