# TMF360: OWASP Top 10 self-assessment

| | |
|---|---|
| Status | **Draft** self-assessment for system owner review. Prepared 2026-11-05 from the code at commit ae73032 (production) |
| Purpose | Give the penetration tester and client security reviewers a map of controls, evidence and known gaps, so testing time goes to real risk |
| Standard | OWASP Top 10:2025 (categories A01–A10). The 2021 category names are given for reviewers using the older list |
| Not a substitute for | An independent penetration test (owner action) or a SOC 2 report |
| Related | [security-architecture.md](security-architecture.md), [part11-matrix.md](part11-matrix.md), `docs/enterprise/incident-response.md` |

**Rating key:** **Controlled** = control built and covered by an automated test · **Partial** = control built, gap listed · **Gap** = not built yet.

## Summary

| # | Category | Rating | Main gap |
|---|---|---|---|
| A01 | Broken Access Control (incl. SSRF) | Controlled | Independent test of row-level security still needed |
| A02 | Security Misconfiguration | Partial | `script-src` still allows inline scripts until nonces are added |
| A03 | Software Supply Chain Failures | Controlled | — |
| A04 | Cryptographic Failures | Controlled | At-rest encryption relies on the provider (confirm via SOC 2 report) |
| A05 | Injection (incl. XSS) | Controlled | — |
| A06 | Insecure Design | Controlled | — |
| A07 | Authentication Failures | Partial | Lockout can be bypassed by calling the auth provider directly |
| A08 | Software or Data Integrity Failures | Controlled | — |
| A09 | Logging and Alerting Failures | Partial | External uptime monitor and alert routing not set up |
| A10 | Mishandling of Exceptional Conditions | Controlled | — |

## A01 Broken Access Control (2021: A01, plus A10 SSRF)

**Controls**
- Every table has row-level security (RLS) and an `org_id`. Study data is gated by `can_access_study()`, which checks study access grants, study membership, expiry, the training flag and site restrictions (Pillar 5, Parts 17, 23 and 25).
- API routes call the database **as the signed-in user** with the user's own token (`lib/api/auth.ts` `requireUser`). So RLS applies to every read and write. The service-role key is server-only and is not used to read data on a user's behalf (`.claude/rules/gxp-compliance.md`).
- Workflow actions (submit, QC, delete, certify, close study) run only inside database functions that check permissions. Guard triggers reject direct writes to `status`, `approved_*` and `deleted_at`.
- Inspectors have no accounts. Each inspection is a time-limited session with a secret link and an access code, stored as SHA-256 only. Every call is re-checked by `inspection_auth()`, and the session's scope is enforced only in security-definer functions.
- Blinded records, per-zone permissions and per-site restrictions are enforced in the database. Duplicate warnings and task reassignment respect what the user can see (`document_visible_to`).
- Legacy unauthenticated routes are retired and return 410 (`/api/invite`, `/api/notify`, `/api/change-password`, `/api/notification-preferences`, `/api/site360-invite*`).
- SSRF: the server makes outbound calls only to fixed hosts (Supabase, Resend, Anthropic, ClinicalTrials.gov from `lib/trialRegistry.ts`). No route fetches a URL supplied by a user.

**Evidence:** `tests/integration/authorization-boundaries.test.ts` (search, counts, notifications, exports, links across orgs, studies and sites), `route-security.test.ts`, `inspection.test.ts`, `scripts/iq-check.sql` (273 checks on PROD, 273/273 on 2026-11-05, including RLS on every table).

**For the tester:** try cross-organisation and cross-study reads through every `/api/v1/*` route, and replay an inspection link after it expires. Also try site-restricted CRO users against document, file and placeholder routes.

## A02 Security Misconfiguration (2021: A05)

**Controls**
- Security headers on every route (`next.config.ts`, Part 32e): `X-Frame-Options SAMEORIGIN`, `Content-Security-Policy: frame-ancestors 'self'`, `X-Content-Type-Options nosniff`, `Referrer-Policy`, `Permissions-Policy`. The host sends HSTS (two-year max-age), and TLS 1.3 is negotiated.
- Storage buckets are private (`Documents`, `exports`). Files are served through short-lived signed URLs after a permission check. The only public bucket is `blog-images`, which holds public content.
- Cron routes fail closed without `CRON_SECRET`. Webhooks fail closed without a valid signature (`/api/inbound/resend` uses Svix; `/api/inbound/email` uses HMAC with a timestamp).
- Secrets live in Vercel environment settings, marked Sensitive. Nothing secret is in the repository or the browser bundle.
- The development database is a separate project and holds structure only, no client data.

- Since 2026-11-10 a full Content-Security-Policy (`lib/csp.ts`: `default-src 'self'`, `object-src 'none'`, `base-uri`/`form-action 'self'`, an allow-list of the hosts in use, no `unsafe-eval`) was sent report-only in the 2026-11-11 release and is **enforced** from the next release, after a run of 19 end-to-end suites (viewer, Office preview, intake, QC, signing, Inspection Mode, exports, migration, Sign360, Trinity, admin, ISF) found one violation: a generator-support check inside JSZip polyfills that is wrapped in try/catch and falls back safely. JSZip is now loaded only when a ZIP or Office file is opened, so ordinary page loads are clean. Anything blocked is reported to `/api/csp-report`, which writes one line to the server log and stores nothing. Test: `tests/unit/csp.test.ts`.

**Gap:** `script-src` still allows inline scripts (Next.js hydration) until per-request nonces are added. *Plan:* nonce-based `script-src` with a review of the static HTML pages.

## A03 Software Supply Chain Failures (2021: A06 Vulnerable Components, part of A08)

**Controls**
- `npm audit --omit=dev`: **0 known vulnerabilities** on 2026-11-05. The critical Next.js and pdfjs-dist advisories were patched in release ae73032 (next 16.4.3, pdfjs-dist 6.4.299, zod 4.6.6).
- `package-lock.json` is committed, and Vercel installs from it.
- The source repository is private. Pushing `main` is the only path to production, and a pre-commit check (build, isolation, style, trust evidence) runs first.
- The app's own code is bundled at build time. Some pages also load scripts or styles from public CDNs; each is version-pinned and carries a SHA-384 Subresource Integrity hash (Tabler icon stylesheet, Leaflet map stylesheet and script), so the browser refuses a changed file. `tests/unit/sri.test.ts` fails if a CDN file is added without a hash.

- GitHub Dependabot checks npm dependencies weekly and opens grouped security-update PRs (`.github/dependabot.yml`).
- A CycloneDX SBOM of the production dependencies is generated per release with `npm run sbom` (`scripts/sbom.mjs` → `docs/validation/sbom/`). The first one, 2026-11-10, lists 103 components.


## A04 Cryptographic Failures (2021: A02)

**Controls**
- HTTPS only, TLS 1.3, HSTS.
- Data at rest is encrypted by the provider (Supabase: AES-256 per provider documentation; to be confirmed against its SOC 2 report).
- Secrets are stored only as hashes: invitation tokens, signup links, inspection session secrets and access codes, and API keys (`api_keys`; the hash is not readable through RLS).
- File integrity: SHA-256 at intake, filing and import, and on a nightly re-check. The audit trail is hash-chained (Pillars 1 and 2).
- Passwords are handled by Supabase Auth (bcrypt). TMF360 never stores or sets passwords; resets are single-use links.

## A05 Injection (2021: A03, includes XSS)

**Controls**
- Database access goes through the Supabase client (parameterised PostgREST) and SQL functions with typed arguments. There is no string-built SQL in application code.
- Every `/api/v1` body is validated by a strict zod schema (`parseBody`), so unknown fields are rejected.
- React escapes output by default. The places that inject HTML are reviewed:
  - Blog Markdown (`lib/blog.ts` `renderMarkdown`): raw HTML is escaped, and links and images go through `safeUrl()`, which drops `javascript:`, `data:` and similar schemes.
  - JSON-LD on blog posts escapes `<`. JSON-LD on `/trials/[condition]` is built only from a fixed condition list.
- E-mail templates escape every user value (`escapeHtml` in `lib/email.ts`).
- CSV and Excel exports: values are written as text. Formula-like values (starting `=`, `+`, `-`, `@`, tab) are neutralised by `safeText()` in `lib/xlsx.ts`. Office previews keep cell values as text.

**Evidence:** `tests/unit/blog.test.ts` (unsafe links dropped, raw HTML escaped), `tests/unit/csv.test.ts`, `security-baseline.test.ts`.

**For the tester:** check the CSV exports (`lib/csv.ts`) for formula injection as well as the Excel ones.

## A06 Insecure Design (2021: A04)

**Controls**
- GxP design rules are enforced by the database, not only the UI:
  - soft delete only, with Final documents needing a second person's signed approval
  - server timestamps only
  - status changes only through workflow functions
  - signatures need a password re-check that produces a single-use `reauth_proofs` row
- A closed study is read-only (guard triggers), and legal holds block deletes.
- There is a threat model for each channel: inspector portal, ingestion API keys, inbound e-mail (allow-listed senders, per-study alias) and Sign360 outside signers (invitation links).
- Sizes are capped: export packages are split into parts that fit the storage limit and one document larger than a part fails early with a clear message (Fix 11), Office previews are capped at 25 MB or 20,000 rows, and EMS imports at 300 MB.
- AI is opt-in per organisation and per capability. AI output is stored as an immutable recommendation row and never changes a record on its own (Part 12). Trinity has a monthly AI budget per organisation.

- Per-user rate limits (since 2026-11-10, `lib/api/ratelimit.ts`): AI requests 300 an hour (classification, metadata, pre-QC, summaries, Trinity inspection runs, `/api/classify`), Trinity questions 60 an hour (also `/api/chat`), export and archive packages 20 an hour, intake uploads 2,000 an hour. Over the limit the API answers 429 with the wait time. Counts are taken atomically by the database function `rate_take` into the append-only `rate_events` table, which only the service role can reach. If the counter is unreachable the call is allowed and logged (defence in depth; GxP work does not stop). Tests: `tests/integration/rate-limits.test.ts`, `tests/unit/ratelimit.test.ts`.
- Sign-in (lockout) and the public `/trust` form (3 per hour per network) keep their own limits.

## A07 Identification and Authentication Failures (2021: A07)

**Controls**
- TMF360 sign-in runs through the server (`POST /api/auth/sign-in`). Failed passwords are counted, and the account locks after the organisation's limit. Administrators are alerted, and optional password expiry is available (`lib/api/lockout.ts`, Part 32e).
- Two-factor sign-in (TOTP) is available and can be enforced per organisation. SAML single sign-on is available per customer.
- Idle sign-out uses an organisation-set timeout.
- E-signatures: the user ID and password are required at the first signature of each session, and the password at every signature. The e-signature statement must be acknowledged first (21 CFR 11.200).
- Accounts are created only from single-use, expiring, hashed invitations. Administrators can't set passwords.
- Inspection access codes lock after 10 failed tries.

**Evidence:** `tests/integration/account-security.test.ts`, `route-security.test.ts`.

**Gap:** someone who calls the Supabase Auth endpoint directly (bypassing TMF360) is not counted toward lockout. The provider's own rate limits still apply. *Plan:* a Supabase password-verification hook (needs the Teams plan; owner decision).

## A08 Software or Data Integrity Failures (2021: A08)

**Controls**
- The audit trail is append-only and hash-chained (triggers block update, delete and truncate). The ISF audit trail is hash-chained too.
- Files are re-hashed by the server on every upload. A nightly re-check flags changed or missing files (DI-07). Duplicates are detected by hash.
- Imports are re-hashed, dry-run, reconciled and accepted with a signature (Part 12b).
- Webhooks are signature-verified with timestamp checks, so replays are refused.
- Deploys are built from the private repository only. Database changes are versioned migrations, applied to DEV first and to PROD after a dry run.

**Evidence:** `scripts/iq-check.sql` (trigger and constraint presence on PROD), `tests/unit/resend-inbound.test.ts`, `tests/integration/security-baseline.test.ts` (audit record hash), `tests/integration/isf-audit-chain.test.ts`.

## A09 Security Logging and Alerting Failures (2021: A09)

**Controls**
- The application audit trail records every change, signature, failed signature check, access change (`access_audit`), inspection activity and account lock.
- Lockouts alert administrators.
- Vercel keeps function and request logs, and Supabase keeps database and auth logs.
- An incident response plan with 72-hour client notice is in `docs/enterprise/incident-response.md`.

**Gaps:** the external uptime monitor and status page are not configured yet (owner action; `NEXT_PUBLIC_STATUS_PAGE_URL`). There is no central alert routing for 5xx spikes or repeated 401/403s. *Plan:* uptime monitor first, then a Vercel log drain with alert rules.

## A10 Mishandling of Exceptional Conditions (new in 2025)

**Controls**
- `/api/v1` routes use one error model (`lib/api/http.ts` `handle`). Database errors are mapped to safe messages (`dbError`), and unexpected errors return a generic 500.
- A failed audit write fails the request (fail closed).
- Cron, webhook and inspection checks fail closed when their secret or configuration is missing.
- Partial failures are reported, not hidden: export size limit, registry outage on TrialFinder pages, and per-item import exceptions.

- The legacy AI routes `/api/chat` and `/api/classify` (sign-in required) used to return the provider's raw error text. Since 2026-11-05 they return a generic message, and the detail stays in the server log.

## Open actions

| # | Action | Owner | Category |
|---|---|---|---|
| 1 | Independent penetration test against this document, with a retest letter | Owner | All |
| 2 | Claude Security scan of `app/api` and `lib`; triage the findings into this document | Claude (needs owner go-ahead for the scan) | All |
| 3 | ~~Content-Security-Policy, report-only then enforced~~ (done 2026-11-11). Left: nonces for inline scripts | Claude | A02 |
| 4 | ~~Dependabot alerts, an SBOM per release and Subresource Integrity on CDN assets~~ (done 2026-11-11) | Claude | A03 |
| 5 | ~~Per-user rate limits on AI, export and upload routes~~ (done 2026-11-10) | Claude | A06 |
| 6 | Supabase password-verification hook | Owner decision (plan) | A07 |
| 7 | Uptime monitor, status page, log-drain alerts | Owner | A09 |
| 8 | ~~Generic errors on `/api/chat` and `/api/classify`~~ (done 2026-11-05) | Claude | A10 |

## Approval

| Role | Name | Signature | Date |
|---|---|---|---|
| System owner | | | |
