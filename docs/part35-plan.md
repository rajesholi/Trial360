# Part 35 — Leadership users and study users (TMF360 only)

Why: the owner wants two clear kinds of user. Leadership is added at platform level and sees every study. Study users
are added inside a study and see only the studies they belong to; when they sign in they go straight into their
study. Today the rule exists underneath but is invisible: access follows the role picked at invitation, a new person
can only be invited at platform level, and study membership is edited from the browser (a GxP gap noted in Part 34).

Scope: TMF360 (`/platform`) only. Site360 invitations are unchanged. **No database change**: study-scoped
invitations (`user_invitations.study_code`, Part 17) and their acceptance already create the study membership.

Status: live on PROD 2026-10-13 (ad937d3). See Release below.

## What exists today (checked 2026-10-13)
- `can_access_study()` gives every study to the org roles System Administrator, Sponsor Admin, TMF Lead and Super User
  (`ALL_STUDY_ROLES` in `lib/api/cro.ts`); every other role sees only studies where it has an active `study_members`
  row (or a CRO `study_access_grants` row).
- `POST /api/v1/studies/:id/cro-access` already invites a CRO person to one study (new email → invitation with
  `study_code`; existing org user → membership; leadership refused). `POST /api/v1/invitations/accept` creates the
  account and the membership. `PATCH /api/v1/study-members/:id` revokes with a reason (never deletes).
- The Study members tab (Part 34b) still adds and removes members by writing `study_members` from the browser.
- Part 34 D154 already sends a user with exactly one study straight into it.

## Decisions
- **D158 Two kinds of user.** *Leadership* = the four all-study roles. *Study users* = every other role. The server
  enforces the split; the forms only reflect it.
- **D159 Platform invites are leadership only.** `POST /api/v1/invitations` for a sponsor organisation accepts only
  `ALL_STUDY_ROLES`; anything else is refused with "Invite study users from the study (Access → Study members)".
  Site360 organisations keep `SITE_ROLES` exactly as today.
- **D160 Study invites are study roles only.** New `POST /api/v1/studies/:id/members` (`invite_users`, study access
  checked): a new email gets a set-your-own-password invitation for this study; an email that already has an account
  in the organisation is added to this study (no second account); a leadership account is refused ("already sees every
  study"); a study role that is an all-study role is refused. Audited with `writeAudit`, and the `access_audit`
  trigger records the membership row. Same pattern and helpers as the CRO route.
- **D161 Study members list.** New `GET /api/v1/studies/:id/members`: the study's members (CRO members stay on the CRO
  tab), pending invitations, and leadership shown read-only as "Has access to all studies (<role>)".
- **D162 Removing a study user** uses the existing `PATCH /study-members/:id` (`revoke`, reason required). The browser
  no longer writes `study_members` anywhere in TMF360 (the Part 34 members section is replaced).
- **D163 One role per person.** A person's role is their organisation role; membership only decides which studies they
  see. (Per-study roles would touch every permission check and the Part 11 signing rules — a separate part.)
- **D164 Who manages members:** `invite_users` — System Administrator, Sponsor Admin, TMF Lead (unchanged).
- **D165 No studies.** A study user with no active study sees "You don't have access to any study yet. Ask your
  administrator to add you to a study." instead of "No studies yet. Create your first study." Platform User management
  shows an **Access** column per user: "All studies", the study codes, or "No studies" (so it can be deactivated).

## Build steps
### 35a — Server
- `app/api/v1/studies/[studyId]/members/route.ts` (GET, POST) reusing `createInvitation`, `ilikeExact`, `loadStudy`,
  `ALL_STUDY_ROLES`; membership row with `party_id` null.
- `app/api/v1/invitations/route.ts`: leadership-only rule for sponsor organisations (D159).
- Access summary for the User management list (study codes per user) through an existing or new `/api/v1/users` read.
- Integration tests (DEV): study invite of a new email → accept → membership → user sees only that study; existing
  user added; leadership refused at study level; study role refused at platform level; revoke removes access; a study
  user cannot read another study; audit entries present.

### 35b — Pages
- `app/platform/StudyMembers.tsx` (own component file): list, "Invite to this study" (email, name, role from study
  roles), copy-link fallback when e-mail is not set up, revoke with reason, "What happens next:" lines.
- Access → Study members uses it; the old members section of `UserManagementPanel` is removed.
- Platform User management: invite form offers leadership roles only (with a line pointing to study invites); Access
  column (D165).
- Studies page: the no-access message (D165).

### 35c — Verification and release
- E2E: admin invites a study user from a study → user accepts → signs in → lands in that study; cannot open another
  study's URL (Part 34 D155 notice); leadership sees every study; platform invite offers leadership roles only.
- Full e2e run, build, compliance check, IQ on PROD, release (no migration).

## Questions (answered 2026-10-13, recommendations taken)
1. Platform invites leadership only, study invites study roles only — **yes**.
2. Per-study roles — **not now** (D163).
3. Who invites at study level — **same leadership roles as today** (D164).
4. A study user removed from their last study — **account stays, sees the no-access message; User management shows
   "No studies"** (D165).

## What changes and how it affects things
- **Users:** admins invite study staff from inside the study; leadership from User management. Study users land in their
  study (already true for one-study users) and never see other studies.
- **Existing accounts:** unchanged. Existing non-leadership users keep their study memberships; no one gains or loses
  access when this ships.
- **Server / compliance:** study-member changes move from browser writes to audited API routes (closes the GxP gap).
  No timestamps from the client; nothing is deleted.
- **Database:** none.
- **Risk:** access control — covered by integration tests that try the forbidden paths, not just the allowed ones.

## Release (2026-10-13)
Released on its own (33d PDF/A stays local): commit ad937d3 pushed and deployed by Vercel from the push. No migrations.
IQ on PROD 241/241. Production smoke: status ok; /platform and /trust 200; the new routes refuse anonymous callers
(401); page health 7/7. Release recorded in system_releases (impact low). On the release tree before the push: build,
pre-commit, unit 55/55, access integration tests 53/53, e2e part35 13/13, part34 34/34 (first run timed out while the
dev server compiled; clean on rerun), smoke 10/10.
