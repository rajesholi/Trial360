# TMF360 — Hosting and security architecture

| | |
|---|---|
| Status | **Draft** for system owner review. Prepared 2026-10-12 from the production configuration |
| Related | Vendor (subprocessor) risk assessment, PHI handling, incident response, Part 11 matrix |

## Components and data flow

```mermaid
flowchart LR
  U[User browser] -- HTTPS TLS 1.2+/1.3, HSTS --> V[Vercel: Next.js app and API routes]
  I[Inspector browser] -- HTTPS, secret link + access code --> V
  M[Mail provider] -- signed webhook --> V
  V -- user's own token, row-level security --> S[(Supabase Postgres: records, audit trail)]
  V -- service role, server only --> S
  V --> F[(Supabase Storage: private buckets)]
  V -- notifications, no document content --> R[Resend e-mail]
  V -- opt-in, per capability --> A[Anthropic Claude API]
```

| Component | Provider | Region (production) | Holds |
|---|---|---|---|
| Web application and API | Vercel | Functions in iad1 (Washington, D.C., USA) | No stored client data; request logs |
| Database and authentication | Supabase (PostgreSQL 17) | us-east-1 (N. Virginia, USA) | Records, metadata, audit trail, signatures, user accounts |
| File storage | Supabase Storage | us-east-1 | Document files (bucket `Documents`), export and archive packages (bucket `exports`); both private |
| Transactional e-mail | Resend | Provider-managed | Recipient addresses and notification text, never documents |
| AI (opt-in) | Anthropic | Provider-managed | Document text sent only for capabilities an organisation switches on |
| Source code | GitHub | Provider-managed | Code only, no client data |

A separate development project (same region) holds structure only, no client data. Data residency outside the USA
(e.g. a dedicated EU deployment) is on the roadmap and not available today.

## Encryption
- **In transit:** HTTPS only. Production negotiates TLS 1.3 (checked 2026-10-12); HSTS with a two-year max-age. Every response also sends X-Frame-Options SAMEORIGIN, frame-ancestors 'self', X-Content-Type-Options nosniff, Referrer-Policy and Permissions-Policy (Part 32e).
  Connections to the database and providers are TLS-encrypted.
- **At rest:** database and file storage are encrypted at rest by Supabase (AES-256 per the provider's
  documentation; to be confirmed against its SOC 2 report in the vendor risk assessment).
- **Integrity:** every file is SHA-256-hashed by the server at intake, filing, import and on a schedule; the audit
  trail is hash-chained.

## Identity and access
- Accounts: e-mail and password through Supabase Auth; optional or enforced two-factor sign-in (TOTP); single sign-on
  by e-mail domain (SAML, per-customer configuration). Accounts are created only from single-use, expiring, hashed
  invitations.
- Sessions: bearer token per request; idle sign-out; password re-check for every signature; user ID and password at the first signature of each session. Sign-in runs through the TMF360 server: failed passwords are counted and lock the account after the organisation's limit (administrators alerted); optional password expiry. No one can set another user's password; resets are single-use links to the user's own e-mail.
- Authorisation: organisation isolation (`org_id` on every row) and row-level security on every table; access per
  study, site and TMF section; blinded records; permission checks inside database functions for every workflow
  action. The service-role key exists only on the server and is never used to read data on a user's behalf.
- Inspectors: no accounts; a time-limited session with a secret link and access code (stored as SHA-256 only),
  locking after 10 failed codes, read-only and fully logged.
- Tests for every channel (search, counts, notifications, exports, links) run at each release
  (`tests/integration/authorization-boundaries.test.ts`).

## Secrets and change management
- Secrets live in the hosting provider's encrypted environment settings, never in code or the browser.
- Code changes go through the pre-commit check (build, isolation, style, due-diligence evidence) and the automated
  test suites; pushing the main branch deploys production; the IQ check runs on production after each release.
- Database changes are migrations applied to development first, then production after a dry run.

## Logging and monitoring
- Application audit trail in the database (append-only, hash-chained), including failed signature checks and
  access changes.
- Hosting request and function logs (Vercel); database logs (Supabase).
- External uptime monitoring and a public status page: being set up (owner action).

## Known gaps (tracked)
| Gap | Plan |
|---|---|
| Full script/style Content-Security-Policy (frame, content-type, referrer and permissions headers are sent since Part 32e) | Separate review of inline styles and the PDF viewer |
| Lockout of attempts made directly against the authentication service, bypassing TMF360 (TMF360 attempts lock the account since Part 32e) | Supabase password verification hook (Teams plan), owner decision |
| Independent penetration test | Owner action |
| SOC 2 report | Owner action |
| Restore drill and point-in-time recovery confirmation | Owner action |
| EU data residency | Roadmap H1 2027 |

## Approval

| Role | Name | Signature | Date |
|---|---|---|---|
| System owner | | | |
