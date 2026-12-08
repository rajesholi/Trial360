# Sign360 — Regulatory requirements for clinical-trial e-signatures

| | |
|---|---|
| System | Sign360 (Trial360 OS), electronic signatures for clinical-trial documents — **not built yet** |
| Status | **Draft** for system owner review. Prepared 2026-10-21. Input to the Sign360 part plan; not a claim of compliance |
| Scope | Signing of clinical-trial records and trial contracts by sponsor, CRO and site staff. **eConsent (participant consent) is out of scope** — see "Out of scope" |
| Related | `docs/trust/part11-matrix.md` (controls already built in TMF360), `docs/trust/annex11-alcoa.md`, `lib/api/signing.ts` (Part 32e) |

## How to read this document
- Regulation text governs; the requirement column paraphrases it. This is a working analysis, not legal advice; each
  sponsor's QA decides what it accepts for its studies.
- **Reuse** = the control already exists in TMF360 (Part 7 / Part 32e) and Sign360 calls it. **New** = must be built.
  **Customer** = met by the regulated company's own procedures.
- **ESN-xx** are the Sign360 requirement IDs in `docs/validation/requirements.csv` (`SGN-` is used for signposts).
  Their coverage is in `coverage-notes.csv` and the traceability matrix: after Part 37a, ESN-01–06, 08 and 10 are built and
  verified by test, ESN-07 and 09 are partial (no PAdES seal yet), ESN-11–12 are not built. Cite them in
  `question-bank.csv` only with the matching status (`trust-check.mjs` enforces it).

## Proposed product decisions (pending owner confirmation)
1. **Name:** Sign360. The current public page (`public/sign360.html`) is branded "Docu360" and pitched as a general
   business tool; it must be rewritten or marked Coming soon before any client sees it.
2. **Signers:** account holders first (TMF360 and Site360 users). External signers second, as invited lightweight
   accounts with e-mail code + password. **No link-only signing, ever.**
3. **Architecture:** a separate module with its own `sign_*` tables. The completed signed document is handed to TMF360
   or Site360 as an intake item, so Rule 2 (no shared tables between TMF360 and Site360) holds.

## 1. United States — 21 CFR Part 11

FDA accepts electronic signatures on clinical-investigation records (including Form FDA 1572) when Part 11 is met.
Guidance: *Part 11, Electronic Records; Electronic Signatures — Scope and Application* (2003) and *Electronic Systems,
Electronic Records, and Electronic Signatures in Clinical Investigations: Questions and Answers* (final, 2024).

| Clause | Requirement | Sign360 control | Reuse / New | Proposed ID |
|---|---|---|---|---|
| 11.10(a) | Validation; ability to discern invalid or altered records | Requirements → tests → IQ/OQ within the existing validation package; altered signed PDFs detectable by hash and seal | Reuse framework, New tests | ESN-01 |
| 11.10(b) | Accurate, complete copies in human-readable and electronic form | Signed PDF + certificate of completion + audit trail export | New | ESN-02 |
| 11.10(c) | Records protected and retrievable for the retention period | Soft delete only, no purge, legal hold respected; filed copy lives in TMF360/ISF retention | Reuse | ESN-03 |
| 11.10(d), (g) | Access limited to authorised people; authority checks | Only the named, invited signer can sign their step; sender permission per study | New (uses existing RLS model) | ESN-04 |
| 11.10(e) | Secure, computer-generated, time-stamped audit trail | Append-only, hash-chained event log: created, sent, viewed, signed, declined, voided, reminded, completed; server timestamps only | New table, Reuse pattern | ESN-05 |
| 11.10(f) | Operational checks to enforce permitted sequencing | Signing order (sequential / parallel) enforced in the database, not the browser | New | ESN-06 |
| 11.10(i) | Training of people who build and use the system | Vendor training records; customer trains its users | Shared / Customer | — |
| 11.10(j) | Written policy holding individuals accountable for their signatures | E-signature statement accepted once per statement version | Reuse (Part 32e) | — |
| 11.10(k) | Controls over system documentation | Existing change control and release notes | Reuse | — |
| 11.30 | Open systems: extra controls (encryption, digital signatures) | TLS everywhere; PAdES seal on every signed PDF. External signers are why this applies | New | ESN-07 |
| **11.50** | Signature manifestation: printed name, date and time, meaning | Stamped onto the PDF at the signature field and in the certificate of completion; shown in every view and printout | **New** | ESN-08 |
| **11.70** | Signatures linked to records so they cannot be excised, copied or transferred | SHA-256 of the exact signed bytes stored with each signature event; final PDF sealed (PAdES) so any change breaks the seal | **New** | ESN-09 |
| 11.100(a) | Signature unique to one individual, never reused or reassigned | One account per person; accounts never shared or renamed to another person | Reuse | — |
| 11.100(b) | Verify identity before establishing a signature | Account holders: existing invitation flow. External signers: invite to a named e-mail, e-mail code, own password, statement acceptance | Reuse + New | ESN-10 |
| 11.100(c) | Certify to FDA that e-signatures are legally binding | One-time letter from the **customer** to FDA | Customer | — |
| 11.200(a) | Two components (ID + password); both at first signing in a session, at least one thereafter | `confirmSigningIdentity` / `reauthenticate` | Reuse (Part 32e) | — |
| 11.300 | Password controls: uniqueness, periodic revision, lockout, loss management | Lockout, expiry, admin cannot set passwords | Reuse (Part 32e) | — |

**Contracts** (site agreements, CDAs, budgets) are commercial records. The ESIGN Act and UETA make them legally valid;
the Part 11 controls above exceed what they require.

**Retention:** 21 CFR 312.62(c) (drugs) and 812.140(d) (devices); the filed copy follows TMF360/ISF retention.

## 2. European Union and United Kingdom

### eIDAS — Regulation (EU) 910/2014, as amended by (EU) 2024/1183
| Level | Definition (paraphrased) | Sign360 |
|---|---|---|
| Simple (SES) | Data in electronic form attached to other data, used to sign | Not enough on its own for GxP |
| **Advanced (AdES)**, Art. 26 | Uniquely linked to the signer; capable of identifying them; created with means under their sole control; linked to the data so any later change is detectable | **Target for v1**: identity per 11.100(b), sole control via own credentials, PAdES seal (ETSI EN 319 142) + RFC 3161 timestamp (ESN-07, ESN-09, ESN-11) |
| Qualified (QES), Art. 25(2) | AdES with a qualified certificate and a qualified signature creation device; equal to handwritten across the EU | **Partner, do not build**: integrate a qualified trust service provider only when a client or country requires it (ESN-12, later) |

### Clinical-trial and GxP guidance
| Source | What it adds for Sign360 |
|---|---|
| EMA *Guideline on computerised systems and electronic data in clinical trials* (2023) | The main EU reference inspectors use: e-signature attributes (identity, meaning, time, link to record), audit trail review, validation, data governance. Map each section to ESN IDs in the plan |
| EU GMP Annex 11 (Computerised Systems; revision in progress) | Validation, audit trail, e-signatures permanently linked to the record, with time and date |
| EU CTR 536/2014, Art. 58 | TMF retained at least 25 years → signed PDFs must stay verifiable for 25 years (ESN-11) |
| GDPR | Signer data (name, e-mail, IP address, signature image, events) is personal data: purpose, data processing agreement, subprocessor list, retention, transfers outside the EU |
| UK: UK eIDAS + MHRA *GXP Data Integrity Guidance and Definitions* (2018) | Same controls; MHRA stresses ALCOA+ and audit trail review |

## 3. International

| Source | What it adds for Sign360 |
|---|---|
| ICH E6(R3) GCP (in force in the EU from July 2025) | Data governance, validation of computerised systems, audit trails, clear responsibility for who signs which essential record |
| ALCOA+ | Attributable (named signer), Legible (manifestation on the PDF), Contemporaneous (server time), Original (sealed bytes), Accurate, Complete, Consistent, Enduring, Available |
| GAMP 5 (2nd ed.) / FDA Computer Software Assurance | Risk-based validation depth; signing is high risk → full scripted testing |
| PDF/A (ISO 19005) + long-term validation (PAdES-LTA) | A signature must still verify in 25 years after the signing certificate expires (ESN-11). Depends on the PDF/A converter choice still open from Part 33d |
| ISO 27001 / SOC 2, penetration test | Not regulations, but every sponsor due-diligence questionnaire asks |

## 4. Document types in scope for v1
| Document | Typical signers | Notes |
|---|---|---|
| Form FDA 1572 | Investigator | FDA accepts Part 11 e-signatures |
| Financial disclosure (FDA 3454/3455 inputs) | Investigators, sub-investigators | |
| Protocol / amendment signature page | PI, sponsor medical monitor | Links to Part 19 amendment acknowledgement |
| Delegation of authority log | PI, delegated staff | Today kept in Site360 (`staff_delegations`) |
| CV and GCP training attestation | Site staff | |
| Clinical trial agreement, CDA, budget | Site, sponsor/CRO | Contract → ESIGN/UETA/eIDAS; QES may be demanded in some EU countries |

## Out of scope
**eConsent (participant informed consent)**. It brings FDA/OHRP eConsent guidance, IRB/ethics approval of the
consent process, HIPAA, participant identity checks and country-by-country acceptance. It belongs with Consent360,
not Sign360 v1.

## 5. Gap summary — what Sign360 must build
1. Signature manifestation stamped on the PDF and a certificate of completion (11.50) — ESN-08, ESN-02
2. Record linking: SHA-256 per signature event + PAdES seal on the final PDF (11.70, eIDAS AdES) — ESN-09, ESN-07.
   Needs a document-signing certificate from a certificate authority (annual cost, owner action)
3. Trusted timestamps (RFC 3161) and long-term validation for 25-year retention — ESN-11
4. External signer identity proofing (11.100(b)) — ESN-10
5. Enforced signing order and sender permissions — ESN-06, ESN-04
6. Append-only, hash-chained signing event log — ESN-05
7. Hand-off of the completed document to TMF360 Document Intake or the ISF
8. Validation: ESN IDs added to `requirements.csv`, traced to tests; new Trust Library answers only once built
9. Later: qualified signatures through a trust service provider — ESN-12

## Customer responsibilities (unchanged by Sign360)
- Letter to FDA certifying e-signatures are legally binding (11.100(c))
- SOPs for e-signature use, account management and periodic audit trail review
- Training records for their users
- Deciding which documents may be e-signed in each country
