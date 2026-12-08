# Part 44 — Two-factor sign-in for platform admins

Owner asked 2026-11-05, after Part 43 gave the admin portals (/admin, /site360/admin) access to every client's data.

## What it does
- **Sign-in:** password → admin check → two-factor. An admin without an authenticator must set one up (QR code or
  key, then the first code) before the portal opens. An admin with one enters the current 6-digit code.
  Screens: `app/admin/_kit/mfa.tsx`; flow: `app/admin/_kit/session.ts`. Same for both portals.
- **Server:** `requirePlatformAdmin` (lib/api/auth.ts) refuses unless the account has a verified authenticator and the
  session's assurance level is aal2. 403 with `details.two_factor = "set_up" | "enter_code"`. It covers every
  `/api/v1/admin/*` route, sign-up link creation and revoke (TMF360 and Site360), and publishing release notes.
- **Database:** `is_platform_admin_mfa()` = `is_platform_admin()` and JWT `aal = aal2`. The 12 admin-only RLS policies
  (demo requests, sign-up links, admin access log, user_roles platform-admin update, ticket replies, and the Site360
  demo, link, ticket and site policies) use it. Migration `20261218000007_part44_admin_mfa.sql`.
- `is_platform_admin()` is unchanged, because `blog_role()` (blog editor) and `guard_user_role_update()` use it.
  Blog editing is a separate sign-in and is not covered by this part.

## Recovery
If an admin loses their phone: Supabase dashboard → Authentication → Users → the user → remove the MFA factor.
The next sign-in at /admin asks them to set up a new one. Doing this is itself a sign-in-security change and should be
noted in the security log.

## Tests
- Integration `tests/integration/admin-mfa.test.ts`: set_up / enter_code refusals, access after the code step,
  RLS hides admin rows at aal1. Admin tests use `fx.platformAdmin()` (authenticator + aal2 session).
- E2E: `admin-console.mjs` sets up an authenticator from the screen; `admin-site360.mjs` enters a code (and a wrong one).

## Rollout
DEV SQL → code deploy → PROD SQL (so the live portal keeps working until the new screens are live).
