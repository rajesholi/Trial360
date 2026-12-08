# TMF360 interim validation summary — 2026-11-06

| | |
|---|---|
| System | TMF360 (Trial360 OS): electronic Trial Master File, hosted at https://www.trial360os.com |
| Version | Production code `ae73032`, released 2026-11-04 (security upgrades next 16.4.3, pdfjs-dist 6.4.299, zod 4.6.6; Fixes 8, 10, 11, 12) |
| Plan | `docs/validation/validation-plan.md` (risk-based; GAMP 5 2nd ed., CSA) |
| Supersedes | `validation-summary-interim-2026-10-14.md` |
| Status | **Interim.** It reports the vendor's IQ and OQ on the current release and lists what is still open. It is not the final validation summary: that follows the pilot PQ and needs the signatures in section 9 |
| Prepared by | Trial360 (vendor), for system owner and customer QA review |

## 1. Purpose
This summary gives customers the validated state of TMF360 before a pilot: the evidence that exists today, what it
shows, and what is still open. It is the vendor validation summary per release (validation responsibility matrix,
row 11). Each customer still writes its own summary for its intended use.

## 2. Scope
**In scope:** TMF360 as released on 2026-11-04. That covers Document Intake and filing, the QC workflow with
electronic signatures, the eTMF plan and completeness, TMF Health and risk, Inspection Mode, reports and exports,
retention, legal hold and archive, AI recommendations, migration and import, certified copies, the eTMF-EMS exchange,
device studies, check-out / check-in, Study Story, study-level user management, Sign360 (clinical-trial e-signatures
inside the study workspace) and the Trinity assistant.

**Out of scope:** Site360 / ISF and Participant360 are separate systems. The ISF has its own installation check
(`scripts/isf-iq-check.sql`, 10/10 on PROD on 2026-11-05) and is not called validated until its own run (ISF-D16).
PDF/A renditions (Part 33d) are on production but switched off until the converter is hosted.

## 3. Requirements and traceability
Baseline: eTMF Development Plan v0.2 plus the enterprise and Sign360 IDs. Statuses are from `traceability-matrix.md`,
regenerated 2026-11-05.

| Status | Count | Requirements |
|---|---|---|
| Verified by test | 210 | — |
| Partial (tested part verified) | 7 | EXP-03, RET-04 (PDF/A converter not hosted), PLT-01 (SSO needs each client's identity provider), REG-12 (regional hosting and GDPR/HIPAA processes are organisational), RM-01 (artifact-ID refactor partly done), ESN-07, ESN-09 (Sign360 sealed PDF needs a document-signing certificate) |
| Implemented, no test cites it | 1 | ENT-04 (indexes; confirmed by IQ) |
| Not built | 3 | PLT-02 (removed at the owner's request), ESN-11, ESN-12 (Sign360, deferred) |
| Not provided (by design) | 2 | DI-06, RET-06: purge of GxP records is deliberately not provided |
| Process / platform | 3 | REG-11 (validation signatures), REG-13 (managed database clock), REG-14 (restore drill) |

No Must requirement is Not built.

## 4. Installation qualification (IQ), production, 2026-11-05

| Step | Result |
|---|---|
| IQ-1 Deployed commit | `ae73032` on `main`, Vercel production (deployment Ready 2026-11-04 08:03 CST) |
| IQ-2 `scripts/iq-check.sql` on PROD | **273 / 273 PASS** (run 2026-11-05): tables, row-level security, guard triggers, private storage, policies, privileges, audit hash chain |
| IQ-2b `scripts/isf-iq-check.sql` on PROD | **10 / 10 PASS** (ISF, separate system, for information) |
| IQ-3 `scripts/page-health-check.js` | **7 / 7** pages respond 200 (2026-11-05) |
| IQ-4 Protected route without a token (`POST /api/v1/legal-holds`) | **401** as expected; `GET /api/status` reports database ok |
| IQ-5 Environment variables in Vercel | **Owner check** (dashboard) |

## 5. Operational qualification (OQ), DEV, 2026-11-06

| Item | Result |
|---|---|
| Report | `docs/validation/oq-report-2026-11-06.md` (code `ae73032`) |
| Tests | **935 tests in 96 files** (348 suites), started 2026-11-06 01:08 UTC. 932 passed, 3 failed; the runner reports FAIL |
| Outcome after investigation | 1 test defect fixed (outdated test); 2 timeouts under full-suite DEV load, which pass when re-run. **No product fault found.** See section 8 |
| End-to-end scripts | Run at each part's release (OQ-3); navigator suite re-run for Fix 12 on 2026-11-04 |
| Authorization boundaries | Persona tests for removed user, no study access, other organisation, inspector session and roles without the permission: all passed in this run |

The previous OQ (2026-10-16, code 8625761, 634/638) is superseded.

## 6. Changes since the last summary
Parts 36–42 (including Sign360, the blog and Trinity), Fixes 1–12 and the 2026-11-04 security release. Change
log: `docs/validation/change-control.md`. Material changes with validation impact:
- **Fix 10 (2026-11-04):** framework and PDF viewer upgrades for critical advisories. Impact: re-test of the document
  viewer and exports. Covered by this OQ (`reports-exports`, `file-versions`, `pdfa` and `sign360-pdf` suites passed). The in-browser viewer isn't covered by the automated suites. The owner still has to
  confirm one PDF opens on production (section 7, item 3).
- **Fix 11 (2026-11-04):** exports stop early, with a clear message, at the storage upload limit (50 MB default).
  Packages above the limit need the owner's storage setting or the multi-part plan (`docs/fix11-multipart-plan.md`).

## 7. 21 CFR Part 11 position
From `docs/trust/part11-matrix.md`: **18 Met, 4 Partial**; the rest are Customer or N/A. The Partial clauses are
11.10(a) (package unsigned; pilot PQ pending), 11.10(c) (no recorded restore drill), 11.10(i) (training records) and
11.10(k) (change control SOP approval).

## 8. Deviations
**DEV-2026-11-06-01 (Minor, closed): outdated ISF archive test.** `archive-now.test.ts` ("an ISF document gets the
database's time and the signed-in archiver") wrote `isf_documents` directly from a user session. Since ISF Phase 2
(2026-10-27, ISF-D12), user sessions can't write ISF records at all, and archiving goes through `isf_archive_record`.
So the refusal (PGRST116, no row returned) is the correct behaviour. The test was written the day before Phase 2 and
was not updated. Fix: the test now checks that a direct write changes nothing, and that `isf_archive_record` stamps
the database's time and the signed-in archiver. It passes (2026-11-05). No product change.

**DEV-2026-11-06-02 (Minor, open): timeouts under full-suite load on DEV.** Two tests failed late in the full run:
- `completeness.test.ts` "matches TMF Health for the study and each zone": HTTP 500
- `reference-study.test.ts` (PQ) "each site and each country computes the same way": 30-second timeout

Both pass when re-run (2026-11-05). This is the same pattern as DEV-2026-10-14-02: stalls on the smallest DEV compute
size during the 935-test run. The 8-second statement timeout on signed-in requests turns a stall into a 500.
Production is unaffected (IQ 273/273). Closes when a full OQ run passes without them. The options are a larger DEV
compute size, or making the integration suite reuse one test organisation (less disk IO).

## 9. Open items before the final validation summary

| # | Item | Owner | Target |
|---|---|---|---|
| 1 | Approve the validation plan, the protocol and this interim summary; sign the OQ report; record IQ-5 | System owner, QA | Before pilot start |
| 2 | Restore drill with timed recovery (RTO ≤ 4 h, RPO ≤ 24 h), then finalise the DR/BCP plan | System owner (drill), Trial360 (plan) | Before pilot start |
| 3 | Record release ae73032 in Releases & validation; open one PDF on production | System owner | Now |
| 4 | Close DEV-2026-11-06-02 with a clean full OQ run | Trial360 | Next OQ |
| 5 | AI accuracy study (DD-071); blocked on the second-person label check | System owner (labels), Trial360 (run) | 2026-11-21 |
| 6 | Approve the SOPs: change control, release management, incident, access review, backup/restore, training | System owner, QA | Before pilot start |
| 7 | Independent penetration test (`docs/trust/owasp-self-assessment.md` prepared for it) | System owner | Before pilot start |
| 8 | Host the PDF/A converter, then run its OQ (`scripts/pdfa-oq.mjs`) | System owner, Trial360 | When hosted |
| 9 | Pilot PQ-1 to PQ-13 with signed user acceptance; then the final validation summary | Pilot customer, Trial360 | Pilot weeks 1–8 |

Until item 5 is done, customers should keep AI classification switched off, or treat its suggestions as unvalidated
aids.

## 10. Conclusion (interim)
The production release of 2026-11-04 is installed as specified (IQ 273/273). Its functions operate as specified on the
automated OQ: 932 of 935 passed in the full run, and the 3 failures were investigated with no product fault found (one
outdated test, fixed; two load timeouts that pass on re-run, open as a Minor deviation). Of the traced requirements,
210 are verified by test, and the gaps are known and stated. TMF360 is ready for a controlled pilot once items 1, 2,
6 and 7 in section 9 are closed.

This summary does not release TMF360 for GxP production use. That decision follows the pilot PQ and the final
summary.

| Role | Name | Signature | Date |
|---|---|---|---|
| Prepared by (vendor) | | | |
| System owner | | | |
| QA reviewer | | | |
