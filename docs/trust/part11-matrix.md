# TMF360 — 21 CFR Part 11 compliance matrix

| | |
|---|---|
| System | TMF360 (Trial360 OS), electronic Trial Master File, hosted at https://www.trial360os.com |
| Version | The `main` commit recorded in the current OQ report |
| Status | **Draft** for system owner and customer QA review. Prepared 2026-10-12; updated 2026-10-12 for Part 32e (released to production 2026-10-12, IQ 239/239); 2026-10-22: 11.30 Met (G8 closed) |
| Related | Validation plan, IQ/OQ/PQ protocol and traceability matrix (`docs/validation/`), question bank DD-023 |

## How to read this matrix
- **Requirement** paraphrases the regulation; the regulation text governs.
- **Responsibility**: *Vendor* = met by TMF360 as delivered; *Customer* = met by the regulated company's own
  procedures; *Shared* = TMF360 provides the control and the customer operates it.
- **Evidence** cites requirement IDs (traced to design, code and tests in `traceability-matrix.md`) and test files.
- **Status**: **Met** = built and verified by automated tests; **Partial** = met in part, gap stated;
  **Customer** = procedural, for the customer's SOPs; **N/A** = not applicable to TMF360.

TMF360 is operated as a **closed system** (§11.3(b)(4)): access to each customer's records is controlled by that
customer's administrators. Because it is reached over the internet, the open-system controls of §11.30 are
addressed as well.

## Subpart B — Electronic records

| Clause | Requirement | How TMF360 meets it | Resp. | Evidence | Status |
|---|---|---|---|---|---|
| 11.10(a) | Validation for accuracy, reliability, consistent intended performance, and the ability to discern invalid or altered records | Risk-based validation (GAMP 5 / CSA): validation plan, IQ check run on production at each release, automated OQ, PQ on a reference study and the customer pilot. Altered records are detectable: every file is hashed at intake and re-hashed on a schedule; the audit trail is hash-chained and verified by IQ. | Shared | REG-11 DI-07 DI-08; `docs/validation/validation-plan.md`, `scripts/iq-check.sql`, `scripts/oq-run.mjs` | **Partial** — package drafted and executed automatically; signatures by system owner and customer QA, and the pilot PQ, pending |
| 11.10(b) | Accurate and complete copies in human-readable and electronic form for inspection | Viewer and logged downloads; Excel reports; ZIP export in Reference Model structure with metadata, audit trail and signatures; Inspection Mode with download controls. | Vendor | REG-06 EXP-02 RPT-02 INS-06 SIG-05 | **Met** |
| 11.10(c) | Protection of records to enable accurate and ready retrieval throughout the retention period | Retention policy per study; legal holds; soft delete only (coded reason, restore window, approval with e-signature for Final records); no purge; closed studies read-only; signed archive package; managed daily backups. | Shared | REG-07 RET-01 RET-02 RET-03 DI-06; `tests/integration/retention-archive.test.ts` | **Partial** — recorded restore drill pending (REG-14) |
| 11.10(d) | Limiting system access to authorised individuals | Personal accounts; row-level security on every table; access per study, site and TMF section; blinded records hidden; inspectors only through time-limited sessions with an access code; idle sign-out; optional two-factor sign-in. Access holds in search, counts, notifications, exports and links. | Shared | REG-03 REG-17 USR-04 USR-05 USR-06 USR-08 PLT-06 INS-01; `tests/integration/authorization-boundaries.test.ts` | **Met** (customer administrators decide who gets access) |
| 11.10(e) | Secure, computer-generated, time-stamped audit trails of create, modify and delete actions; changes do not obscure prior values; retained as long as the records; available for review and copying | Written by the database for every create, update, status change and delete request, with user, server time, old and new values and reason; append-only and hash-chained; metadata corrections are new versions; never purged; exportable to Excel and included in archive packages. | Vendor | REG-01 REG-02 DI-03 DI-05 DI-08 DI-09 RPT-01 RPT-02; `tests/integration/security-baseline.test.ts`, `tests/integration/server-timestamps.test.ts` | **Met** |
| 11.10(f) | Operational system checks to enforce permitted sequencing of steps and events | Database guards: a document reaches Under Review only through QC submission and Approved only through a completed QC task; File Plan steps in order; study lifecycle transitions; closed-study and legal-hold guards. | Vendor | WFL-01 QC-04 ENT-09 RET-03; `tests/integration/qc-workflow.test.ts`, `tests/integration/lifecycle.test.ts` | **Met** |
| 11.10(g) | Authority checks: only authorised individuals can use the system, sign, access input/output devices, alter records or perform operations | Every action checks the user's permission in the database; the signature matrix ties each signed action to the permitted roles; designated certifiers for certified copies; administrators cannot raise their own rights. | Vendor | USR-02 USR-08 SIG-04 CCP-02; `tests/integration/authorization-boundaries.test.ts` | **Met** |
| 11.10(h) | Device checks to determine the validity of the source of data input | Inputs are accepted only from authenticated sources: signed-in users, API calls authenticated as the user, intake e-mail through a signed provider webhook and a per-study sender allow-list, inspector sessions with secret link and access code. Every file is re-hashed by the server. | Vendor | STG-02 STG-03 MIG-10 INS-01 DI-01; `tests/integration/intake-email.test.ts` | **Met** |
| 11.10(i) | People who develop, maintain or use the system have the education, training and experience for their tasks | Vendor: training records for everyone with system access. Customer: user training; TMF360 provides a separate training environment (training studies and training-only users). | Shared | PLT-05 | **Partial** — vendor training records are an owner action; user training is the customer's |
| 11.10(j) | Written policies holding individuals accountable for actions initiated under their electronic signatures | Customer SOP. TMF360 supports it: before a user's first signature they accept that their electronic signature is the legally binding equivalent of their handwritten signature; the acceptance is stored with server time and audited, and each signature shows its meaning before signing. | Customer | SIG-01; `tests/integration/part32e.test.ts` | **Customer** (product support in place) |
| 11.10(k) | Controls over systems documentation: distribution, access and use; revision and change control with an audit trail of changes | All system documentation (requirements, design, validation, procedures) is version-controlled with full history alongside the code; change-control procedure. | Vendor | `docs/validation/change-control.md` | **Partial** — change control is a draft until the SOP is approved |
| 11.30 | Open systems: controls to ensure authenticity, integrity and confidentiality from creation to receipt, e.g. encryption and digital signature standards | HTTPS only (TLS 1.3 negotiated in production, HSTS); database and file storage encrypted at rest (AES-256); every file SHA-256-hashed by the server on receipt and re-checked on a schedule; hash-chained audit trail; Part 11 electronic signatures bound to their records. | Shared | DI-01 DI-07; `docs/trust/security-architecture.md`, `docs/enterprise/vendor-risk-assessment.md` | **Met** — a certificate-based seal (PAdES) on exported PDFs is planned (Sign360 36b) and is not needed for Part 11 electronic signatures |
| 11.50(a) | Signed records show the signer's printed name, date and time of signing, and the meaning of the signature | Each signature event stores and displays the signer's name, e-mail, server time stamp and meaning. | Vendor | REG-05 SIG-01; `tests/integration/qc-api.test.ts` | **Met** |
| 11.50(b) | The manifestation is subject to the same controls as the record and included in any human-readable form | Signature events are append-only and appear in the viewer, reports, exports, archive and transfer packages. | Vendor | SIG-05 REG-05 | **Met** |
| 11.70 | Signatures linked to their records so they cannot be excised, copied or transferred to falsify a record | Each signature is bound to the document, the exact file version and its SHA-256 hash; signature events cannot be changed or deleted. | Vendor | SIG-02; `tests/integration/qc-api.test.ts`, `tests/integration/certified-copies.test.ts` | **Met** |

## Subpart C — Electronic signatures

| Clause | Requirement | How TMF360 meets it | Resp. | Evidence | Status |
|---|---|---|---|---|---|
| 11.100(a) | Each electronic signature is unique to one individual and not reused or reassigned | One account per person (unique e-mail); internal user IDs are never reused; leavers are deactivated, not deleted, so their signatures stay attributable. | Vendor | REG-03 USR-01 | **Met** |
| 11.100(b) | Identity verified before an electronic signature is established | Accounts are created only from single-use, expiring invitations sent to the person's e-mail by a customer administrator. Verifying the person's identity is the customer's procedure. | Shared | USR-01; `tests/integration/account-security.test.ts` | **Customer** (TMF360 supports it) |
| 11.100(c) | Certification to FDA that electronic signatures are the legally binding equivalent of handwritten signatures | Letter submitted by the regulated company. | Customer | — | **Customer** |
| 11.200(a)(1) | Non-biometric signatures use two distinct components (ID and password); first signing in a session uses all components, later signings at least one; outside a continuous session, all components each time | The first signature of each sign-in session requires the user ID (e-mail) and password; later signatures in the same session require the password, checked by the server, which issues a single-use proof consumed by the signature. A new sign-in is a new session. | Vendor | SIG-01 SIG-03; `tests/integration/part32e.test.ts`, `tests/e2e/part32e.mjs` | **Met** |
| 11.200(a)(2) | Used only by their genuine owners | Personal accounts; passwords known only to the user and stored hashed by the authentication provider; optional two-factor sign-in. | Shared | PLT-01; `tests/integration/mfa.test.ts` | **Met** (customer policy forbids sharing) |
| 11.200(a)(3) | Use by anyone other than the genuine owner would require collaboration of two or more individuals | Passwords are stored hashed by the authentication provider and no one can read them. Administrators cannot set a password: they can only send a single-use reset link to the user's own e-mail, and users reset their own password through "Forgot password". Administrators cannot sign on a user's behalf. | Vendor | SIG-01; `tests/integration/route-security.test.ts`, `tests/integration/part32e.test.ts` | **Met** |
| 11.200(b) | Biometric signatures can be used only by their genuine owners | Biometric signatures are not used. | — | — | **N/A** |
| 11.300(a) | Uniqueness of each ID and password combination | E-mail addresses are unique per account. | Vendor | REG-03 | **Met** |
| 11.300(b) | IDs and passwords periodically checked, recalled or revised (e.g. password ageing) | Organisation setting for password expiry (30–365 days): an expired password must be replaced at sign-in. Every password the user sets is recorded. User list export for periodic access reviews; deactivation. | Shared | USR-01; `tests/integration/part32e.test.ts` | **Met** (the customer sets the expiry and runs access reviews) |
| 11.300(c) | Loss management: deauthorise lost, stolen or compromised credentials and issue replacements with controls | Administrators deactivate an account immediately; the user resets the password through their own e-mail; two-factor can be re-enrolled. | Shared | USR-01 PLT-01 | **Met** |
| 11.300(d) | Transaction safeguards against unauthorised use; detect and report attempts to the security unit and management | Every password check made through TMF360 (sign-in, signature, identity confirmation, password change) is recorded. After the organisation's limit (3–10 consecutive failures) the account is locked for the set period in the authentication service itself, the lock is audited, and the organisation's administrators get an in-app notice and an e-mail; they can unlock early with a reason. Inspector access codes lock after 10 failures. | Vendor | INS-01 SIG-01; `tests/integration/part32e.test.ts`, `tests/e2e/part32e.mjs` | **Met** — residual risk: attempts made directly against the authentication service (bypassing TMF360) before a lock are limited by its per-network rate limit, not counted |
| 11.300(e) | Initial and periodic testing of devices that bear or generate ID or password information (tokens, cards) | No hardware tokens are issued; two-factor uses standard authenticator apps on the user's own device. | — | PLT-01 | **N/A** |

## Summary

| Status | Clauses |
|---|---|
| Met | 11.10(b), (d), (e), (f), (g), (h); 11.30; 11.50(a), (b); 11.70; 11.100(a); 11.200(a)(1), (a)(2), (a)(3); 11.300(a), (b), (c), (d) — **18** |
| Partial | 11.10(a), (c), (i), (k) — **4** |
| Customer | 11.10(j); 11.100(b), (c) — **3** |
| N/A | 11.200(b); 11.300(e) — **2** |

## Gaps and actions

| # | Gap | Clause | Action | Owner |
|---|---|---|---|---|
| G1 | No one-time acknowledgement that the user's electronic signature is the legally binding equivalent of a handwritten signature | 11.10(j), 11.100 | Built (Part 32e) | Done |
| G2 | User ID not re-entered at signing | 11.200(a)(1) | Built (Part 32e) | Done |
| G3 | No account lockout or administrator alert after repeated failed sign-ins or signature checks | 11.300(d) | Built (Part 32e); residual risk noted under 11.300(d) | Done |
| G4 | No configurable password policy or expiry | 11.300(b) | Built (Part 32e) | Done |
| G5 | Validation package not yet signed; pilot PQ pending | 11.10(a) | Owner and customer QA sign; run the pilot | Owner |
| G6 | Restore drill not yet recorded | 11.10(c) | Timed restore drill and report | Owner |
| G7 | Vendor training records; change-control SOP approval | 11.10(i), (k) | Record training; approve SOPs | Owner |
| G8 | Security architecture document | 11.30 | Issued 2026-10-12 (`security-architecture.md`) | Done |
| G9 | Administrators can set a user's password; no self-service reset | 11.200(a)(3) | Built (Part 32e) | Done |

## Approval

| Role | Name | Signature | Date |
|---|---|---|---|
| System owner | | | |
| Customer QA | | | |
