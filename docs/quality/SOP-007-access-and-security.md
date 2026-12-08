# SOP-007 Vendor access to production and information security

| | |
|---|---|
| Version | 0.1 draft, 2026-10-14 |
| Owner | System Owner |
| Approver | QA reviewer |
| Builds on | `docs/trust/security-architecture.md` |

## 1. Purpose
Controls how Trial360 personnel get, use and lose access to the systems that hold customer data. It also sets the
baseline security practices for the product.

Customer users' access inside TMF360 is managed by each customer's administrators and is not covered here.

## 2. Systems in scope

| System | Holds | Who may have access |
|---|---|---|
| Supabase (PROD project) | Customer records, files, audit trail, accounts | System Owner; named deputy (emergency only) |
| Supabase (DEV project) | Structure only and synthetic test data; no customer data | Developers |
| Vercel | Application, environment secrets, request logs | System Owner; named deputy (emergency only) |
| GitHub repository (private since 2026-10-14) | Source code, migrations, quality documents; no customer data | Developers, QA reviewer (read) |
| Resend, Anthropic | E-mail delivery; AI requests when switched on | System Owner |
| Credentials vault | Recovery codes, keys | System Owner; deputy (sealed) |

## 3. Procedure

### 3.1 Granting and removing access
1. **Grant.** Access is personal and given only for a need, with the least privilege that meets it. Every account
   uses two-factor authentication. Shared accounts are not allowed. Each grant is recorded in the access register:
   person, system, role, date, reason, approver.
2. **Remove.** When someone leaves, or no longer needs access, remove it the same day. Rotate any secret they could
   have seen. Record the removal.
3. **Review.** Every quarter, compare each system's member list with the access register. Correct differences and
   record the review.

### 3.2 Working with production data
4. **Production data access.** Trial360 staff do not read customer records unless:
   - the customer asks, for support, or
   - it is needed to handle an incident

   In either case it is recorded in the incident or support record. Production SQL is run read-only unless a change
   is released under SOP-003.
5. **Tooling guard rails.** Development tools, including the AI coding assistant, run with the guard rails in
   `.claude/settings.json` and `.claude/hooks/pre-tool-check.mjs`. These block destructive commands and
   destructive SQL on PROD.
6. **Secrets.** Secrets live only in Vercel environment settings and the credentials vault. They are never in code,
   commits, documents or the browser. A leaked secret is a Critical incident (SOP-005): rotate it at once.
7. **Test data.** DEV and training environments use synthetic data. Customer data is never copied to DEV.

### 3.3 Product security baseline
8. **Product security baseline**, checked at every release by the test suites and the IQ check:
   - TLS for all connections
   - row-level security on every table
   - private storage with short-lived signed links
   - append-only, hash-chained audit trail
   - server-side timestamps
   - account lockout
   - browser security headers
9. **Vulnerability management.**
   - Run `npm audit` before each release. High or critical findings in runtime dependencies are fixed, or a reason
     is recorded.
   - Apply provider security notices within 30 days, or within 7 days if critical.
   - Commission an independent penetration test once a year and after a major architectural change. Track its
     findings as deviations (SOP-004).

## 4. Records produced
Access register; quarterly access reviews; secret rotation log; penetration test reports and remediation.

## 5. References
21 CFR 11.10(d), 11.10(g), 11.30; EU GMP Annex 11 §12; ISO/IEC 27001 Annex A (access control) as guidance.
