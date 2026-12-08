# Part 32 — Due-diligence readiness for every client (Trust Library)

Why: the first client (Endogenix, medical device) sent two due-diligence instruments: a vendor questionnaire with
contract clauses, and a scored assessment with eight knockout criteria. Every regulated sponsor and CRO will ask
the same things in a different order. Part 32 makes the answers a maintained part of the system: one question bank,
each answer backed by evidence in this repo, checked at every release so an answer can never claim more than the
system does. A new client's questionnaire is then mapped to the bank and a response is generated, with the gaps
listed honestly.

Status: approved by the owner 2026-10-12 (recommended answers: client files outside git, public `/trust` page,
in-app release notes, bank first). **32a done** (122 questions, check in `pre-commit-check.sh` step 7).

## What changes
- **Docs (no database):** `docs/trust/` — question bank, standard evidence documents, response template.
- **Scripts:** `scripts/trust-check.mjs` (consistency gate, added to `pre-commit-check.sh`),
  `scripts/trust-response.mjs` (draft response for one client questionnaire), `scripts/trust-pack.mjs`
  (dated evidence pack with a hash manifest).
- **Database (DEV first, then PROD):** `system_releases` (release notes with validation impact),
  `trust_requests` (requests for the evidence pack from the public page). Migration `20261122000001_part32_trust`.
- **API:** `GET /api/status` (public, for uptime monitoring), `GET /api/v1/releases`, `POST /api/v1/releases`
  (system owner only), `POST /api/trust-request` (public, rate-limited), `POST /api/inbound/resend` (Resend adapter
  for the Part 14e intake email).
- **UI:** public page `/trust`; in TMF360 a "Releases & validation impact" panel for administrators.
- **Tests:** `tests/unit/trust-check.test.ts`, `tests/integration/part32.test.ts`, `tests/e2e/part32.mjs`.

## Decisions
- **D130 One question bank, client-neutral.** `docs/trust/question-bank.csv`, one row per canonical question:
  `id` (DD-001…), `domain` (company, product, validation, part11, tmf, device, security, privacy, continuity,
  support, inspection, commercial, contract, exit, references, ai), `question`, `answer` (written for a client's QA
  reader), `status` (Available / Partial / Planned / Not available / Owner action), `evidence` (repo paths,
  requirement IDs, test files), `planned_date`, `owner`, `last_verified`. Seeded from both Endogenix instruments
  (de-duplicated) plus the topics common to standard security questionnaires. Answers never name a client.
- **D131 Client questionnaires stay out of git.** Each received questionnaire goes in `clients/<client>/`
  (git-ignored): the original file and a mapping `mapping.csv` (their question no. → DD id, or `new`). Questions
  marked `new` are added to the bank in client-neutral wording, so the bank grows with every client.
- **D132 An answer can't claim more than the system does.** `trust-check.mjs` fails the pre-commit check when:
  - an evidence path doesn't exist;
  - a cited requirement ID isn't in `requirements.csv`, or the answer says Available while the traceability
    status is Not built / Partial;
  - status is Planned without a `planned_date`, or the date has passed;
  - a row is unverified for more than 180 days (warning).
  It writes `docs/trust/trust-status.md`: counts per domain and status, open owner actions, overdue plans.
- **D133 Standard evidence documents, written once, for all clients** (`docs/trust/`, each Draft until the owner
  approves it with name and date):
  1. 21 CFR Part 11 compliance matrix (each subpart B/C clause → control → requirement IDs → tests)
  2. EU Annex 11 matrix and ALCOA+ mapping
  3. Standards alignment: ICH E6(R3), ISO 14155, EU MDR, GAMP 5 / CSA, TMF RM 3.3.1, eTMF-EMS
  4. Validation responsibility matrix (vendor vs customer, CSA-aligned) and validation summary to date
  5. Hosting and security architecture (providers, regions, encryption, access model, subprocessors)
  6. Disaster recovery and business continuity (RTO/RPO filled in from the restore drill)
  7. Data ownership, export and exit; 25-year archiving policy
  8. Release and change management (links the existing `change-control.md`) with a release-notes template
  9. AI description: engine, where it runs, what data it sees, off-by-default switches, accuracy method
  10. Product roadmap (24 months) and TMF Standard Model V1 migration commitment
  Existing drafts (`docs/enterprise/*`, `docs/validation/*`) are referenced, not copied.
- **D134 Response generator.** `node scripts/trust-response.mjs clients/<client>` writes
  `clients/<client>/response.md`: every client question in their order with our answer, status and evidence list,
  then a summary of Not available / Owner action items. Exported to Word or PDF for sending. Claude does the
  mapping when a new questionnaire arrives; the owner reviews before anything is sent.
- **D135 Evidence pack.** `node scripts/trust-pack.mjs` builds `trust-pack-<date>.zip` from the approved documents,
  the latest IQ result, OQ report and traceability matrix, with a manifest of SHA-256 hashes. Shared only under NDA.
- **D136 Release notes with validation impact, in the product.** `system_releases`: version (git commit), release
  date (server time), summary, impact (`none` / `low` / `retest`), affected requirement IDs, IQ result. Written by
  the system owner through the API at each release; read-only and append-only. Organisation administrators see them
  in "Releases & validation impact" and are emailed when a release has impact `low` or `retest`. This answers
  "how are validated customers notified of changes" for every client.
- **D137 Public trust page `/trust`.** Security and compliance overview, subprocessor list, link to the status page,
  current validation status (plain wording from `trust-status.md`, no internal detail), and a form to request the
  evidence pack under NDA (stored in `trust_requests`, owner emailed). Separate from TMF360 and Site360 demo
  request tables (Rule 3).
- **D138 Public status endpoint.** `GET /api/status` returns app up + database reachable, no data, no version
  detail; used by the external uptime monitor that feeds the status page.
- **D139 Resend adapter for intake email.** `POST /api/inbound/resend` verifies Resend's webhook signature
  (`RESEND_WEBHOOK_SECRET`), fetches the received email and attachments from Resend, and passes them to the existing
  `processMessage` (Part 14e) unchanged. Domain `intake.trial360os.com`, one address per study.

## Product gaps found by due diligence (later parts, not Part 32)
Tracked in the bank as Planned with dates once scheduled:
- PDF/A renditions for export and archive
- eTMF-EMS v1.0.2 conformance check (built against v1.0)
- Study profile drug / device with a device artifact pack (IDE, CE/MDR, device accountability, explant)
- Document check-out / check-in
- EU deployment (data residency per client)
- eISF / site exchange (Part 10 on hold; owner decision)

## Owner actions (cannot be done in code)
Legal entity, pricing, SOC 2 programme, escrow, pen test, insurance, validation partner, references, counsel
templates (MSA, Quality Agreement, DPA, BAA), restore drill, uptime monitor sign-up, Resend receiving + DNS. Each is
a bank row with status Owner action, so every response shows them honestly.

## Build order
1. 32a — bank seeded, `trust-check.mjs`, `trust-status.md`, git-ignored `clients/` with the Endogenix mapping
2. 32b — evidence documents 1–10 (Part 11 matrix first)
3. 32c — response generator + Endogenix response draft; evidence pack script
4. 32d — status endpoint, Resend adapter, `system_releases` + panel, `/trust` page (SQL on DEV first)
5. 32e — Part 11 hardening from the matrix gaps (`docs/trust/part11-matrix.md` G1–G4), due 2026-11-14:
   one-time e-signature acknowledgement (11.10(j)/11.100), administrators send reset links instead of setting passwords + "Forgot password" (11.200(a)(3)), user ID + password at the first signature of a session
   (11.200(a)(1)), account lockout with administrator alert (11.300(d)), password expiry setting (11.300(b)),
   browser security headers beyond HSTS (frame-ancestors, X-Content-Type-Options, Referrer-Policy,
   Permissions-Policy; found missing on production 2026-10-12, `docs/trust/security-architecture.md`)

32b done 2026-10-12: `docs/trust/` part11-matrix, annex11-alcoa, standards-alignment, validation-responsibility-matrix,
roadmap, security-architecture, exit-and-archiving, release-management, ai-description. DR/BCP waits for the restore
drill (owner action).
Each step: tests, build, local checkpoint commit; push when Part 32 is complete.

## Verification
- `trust-check.mjs` mutation test: a fake Available answer citing a Not-built requirement must fail the check.
- Integration: releases append-only and owner-only; trust request rate limit; Resend adapter rejects a bad
  signature and an unknown sender; status endpoint leaks nothing.
- e2e: `/trust` request form; Releases panel visible to administrators only.

## 32e — Part 11 hardening (design, 2026-10-12)

Closes `docs/trust/part11-matrix.md` gaps G1–G4 and G9, plus the browser security headers.
Migration `20261122000001_part32e_signing_security` (DEV first, then PROD).

### What changes
- **Database:** `esignature_acknowledgements`, `signing_sessions`, `auth_failures`, `account_lockouts`,
  `user_password_changes` (all append-only or service-written); `org_security_settings` gets `max_failed_attempts`,
  `lockout_minutes`, `password_max_age_days`; helper functions for the effective policy of a user.
- **API:** `POST /api/auth/sign-in` (public), `POST /api/auth/password-reset` (public), `GET /api/v1/me/signing`,
  `POST /api/v1/me/signing`, `POST /api/v1/me/password`, `POST /api/v1/users/:id/password-reset`,
  `POST /api/v1/users/:id/unlock`; `reauthenticate()` enforces acknowledgement and session identity and counts
  failures; `PUT /api/v1/users/:id/password` removed. Logic in `lib/api/signing.ts` and `lib/api/lockout.ts`.
- **UI:** platform sign-in goes through `/api/auth/sign-in` (then `setSession`; two-factor and SSO unchanged);
  "Forgot password" and an expired-password form; reset-password page; one global `SigningIdentityDialog` opened by
  `apiFetch` when the server answers `signing_identity_required`, which then retries the request once (no change to
  the 13 signing panels); user management: "Send reset link" and "Unlock" instead of "Change password"; security
  settings: lockout and password-expiry fields.
- **Config:** security headers in `next.config.ts`.
- **Tests:** `tests/integration/part32e.test.ts`, `tests/unit/signing.test.ts`, `tests/e2e/part32e.mjs`.

### Decisions
- **D140 Sign-in through the server.** `POST /api/auth/sign-in {email, password, new_password?}` checks lockout,
  signs in with the public key, counts the failure or clears the counter, checks password age, and returns the
  session tokens; the browser calls `setSession`, then the existing two-factor step runs. One generic message for
  unknown e-mail and wrong password. Site360, Participant360 and the platform admin portal keep their own sign-in.
- **D141 Account lockout (G3, §11.300(d)).** Per organisation: `max_failed_attempts` (default 5, 3–10) and
  `lockout_minutes` (default 30, 5–1440); a user in several organisations gets the strictest. Consecutive failures
  of sign-in, signature password checks and signing identity checks within 24 hours count; a success clears them.
  At the limit the account is banned in Supabase Auth for the lockout period (so direct sign-in attempts are
  refused too), an `account_lockouts` row and an audit entry are written, and the organisation's administrators get
  an in-app notice and an e-mail. Administrators with `manage_roles` can unlock early with a reason. Attempts made
  directly against the authentication service before a lockout are not counted; they are limited by the provider's
  per-IP rate limit (the Supabase password verification hook, Teams plan, would close this — noted as a residual
  risk).
- **D142 Password expiry (G4, §11.300(b)).** `password_max_age_days` per organisation (off by default; 30–365).
  Every password set by the user is recorded in `user_password_changes` (invitation, self-service change, reset).
  Sign-in with an expired password returns `password_expired`; the form asks for a new one and the same request
  sets it. Single sign-on users are not affected.
- **D143 Electronic signature acknowledgement (G1, §11.10(j), §11.100).** Before a user's first signature they
  accept: "I understand that my electronic signature in TMF360 is the legally binding equivalent of my handwritten
  signature." Stored once per user and statement version with server time, session and audit entry; append-only.
- **D144 User ID and password at the first signature of a session (G2, §11.200(a)(1)).** `reauthenticate()` first
  checks that the user has accepted the statement and that this session (`session_id` in the access token) has been
  confirmed; if not it answers 428 `signing_identity_required` before any password check. The dialog asks for the
  user's e-mail (user ID), password and, the first time, the acknowledgement; `POST /me/signing` verifies
  them (failures count towards lockout) and confirms the session. Later signatures in the same session need the
  password only. A new sign-in is a new session.
- **D145 No one sets another user's password (G9, §11.200(a)(3)).** The administrator action becomes "Send reset
  link": a single-use recovery link to the user's own e-mail. "Forgot password" on the sign-in page does the same
  without revealing whether the address exists. The reset page sets the password through `POST /me/password`, which
  accepts a recovery session (`amr` = recovery) or the current password.
- **D146 Browser security headers.** All routes: `X-Frame-Options: SAMEORIGIN`,
  `Content-Security-Policy: frame-ancestors 'self'`, `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`.
  A full script/style CSP is not added now (inline styles and the PDF viewer need a separate review).

## 32d — built (2026-10-12)
Migration `20261122000002_part32d_releases_trust` (DEV applied). `GET /api/status`; `POST /api/inbound/resend`
(`lib/api/resend-inbound.ts`, Svix-signed webhook, message and attachments fetched from the Resend API, then the
Part 14e `processMessage`); `GET/POST /api/v1/releases` + panel "Releases & validation" (`app/platform/Releases.tsx`);
public `/trust` page + `POST /api/trust-request` (rate-limited, honeypot, operators e-mailed).
Owner set-up for intake e-mail: Resend receiving on `intake.trial360os.com` (MX on the `intake` host only), webhook
`email.received` → `https://www.trial360os.com/api/inbound/resend`, Vercel env `RESEND_WEBHOOK_SECRET`,
`INBOUND_EMAIL_DOMAIN=intake.trial360os.com`, `RESEND_API_KEY` with receiving access.

## Verification results (DEV, 2026-10-12)
- Integration: full suite 540/542 before the rate-limit fix; the 2 failures (migration-import acceptance timing out
  late in the run) pass alone in 5.7 s after the fix. Part 32d + 32e + route-security: 29/29. Mutation checks: removing
  the signing-identity guard fails 2 tests; removing the lockout threshold fails 3.
- Unit: trust check 10, password check 4 (only invalid credentials count; rate limits and outages never lock),
  Resend adapter 3.
- E2E: part32e 16/16, part32d 8/8; the 7 signing scripts (lifecycle, qc, post-filing, archive, migration, risk,
  part30) pass through the new identity dialog; smoke 10/10, navigator 17/17, part31 8/8, intake passes.
- IQ check on DEV: 239/239 (3 new Part 32 checks).
- Part 11 matrix after 32e: 17 met, 5 partly met, 3 customer, 2 not applicable.

## Release (2026-10-12)
Migrations 20261122000001 and 20261122000002 applied to PROD; IQ check on PROD 239/239; commit 87d08fa pushed to
main. The GitHub push did not trigger a Vercel build (commit status stayed pending); the production deployment was
created from the same commit through the Vercel API and went live in about two minutes. Production smoke: status
endpoint ok, all six security headers sent, /trust, /platform, /platform/reset-password 200, generic sign-in error,
unsigned Resend webhook 401, old admin set-password route 404, page health 7/7. Release recorded in system_releases
(impact retest; SIG-01, SIG-03, PLT-01, PLT-06, USR-01).
