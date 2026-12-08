# TMF360 interim validation summary — 2026-10-14

| | |
|---|---|
| System | TMF360 (Trial360 OS): electronic Trial Master File, hosted at https://www.trial360os.com |
| Version | Production code `021cadc` (record commit `6817f77`), released 2026-10-14: Parts 1–35 and two header releases |
| Plan | `docs/validation/validation-plan.md` (risk-based; GAMP 5 2nd ed., CSA) |
| Status | **Interim.** It reports the vendor's IQ and OQ on the current release and lists what is still open. It is not the final validation summary: that follows the pilot PQ and needs the signatures in section 8. |
| Prepared by | Trial360 (vendor), for system owner and customer QA review |

## 1. Purpose

Customers need to know the validated state of TMF360 before a pilot starts. This summary gives:
- the evidence that exists today
- what it shows
- what is still open, with an owner and a date

It is the "vendor validation summary per release" in the validation responsibility matrix
(`docs/trust/validation-responsibility-matrix.md`, row 11). Each customer still writes its own summary for its intended
use.

## 2. Scope

**In scope:** TMF360 as released on 2026-10-14. That covers:
- Document Intake and filing
- QC workflow with electronic signatures
- eTMF plan and completeness
- TMF Health and risk
- Inspection Mode
- reports and exports
- retention, legal hold and archive
- AI recommendations
- migration and import
- certified copies
- the eTMF-EMS exchange
- device studies
- check-out / check-in
- Study Story
- study-level user management

**Out of scope:**
- Site360 / ISF and Participant360. These are separate systems; Part 10 sponsor–site exchange is on hold.
- Part 33d (PDF/A renditions). It is built but not released (see section 6).

## 3. Requirements and traceability

The baseline is the eTMF Development Plan v0.2: 214 requirement IDs in `requirements.csv`, carrying the
Baseline wording. Coverage was reviewed against that wording on 2026-10-11 (`coverage-notes.csv`). Statuses below are
from `traceability-matrix.md`, generated 2026-10-13.

| Status | Count | Requirements |
|---|---|---|
| Verified by test | 200 | — |
| Partial (tested part verified) | 5 | EXP-03, RET-04 (no PDF/A yet), PLT-01 (SSO needs each client's identity provider), REG-12 (regional hosting and GDPR/HIPAA processes are organisational), RM-01 (artifact-ID refactor partly done) |
| Implemented, no test cites it | 1 | ENT-04 (indexes; confirmed by IQ on each environment) |
| Not built | 3 | HLT-07 (Could), RPT-05 (Could), PLT-02 (Should; removed at the owner's request on 2026-10-13) |
| Not provided (by design) | 2 | DI-06, RET-06: purge of GxP records is deliberately not provided |
| Process / platform | 3 | REG-11 (validation signatures), REG-13 (managed database clock), REG-14 (restore drill) |

No Must requirement is Not built.

## 4. Installation qualification (IQ), production, 2026-10-14

| Step | Result |
|---|---|
| IQ-1 Deployed commit | `6817f77` on `main` (code `021cadc`), Vercel production |
| IQ-2 `scripts/iq-check.sql` on PROD | **241 / 241 PASS** (run 2026-10-14 16:41 UTC). Covers: tables, row-level security on, guard triggers, private storage, policies, privileges, and audit hash chain valid for all organisations. |
| IQ-3 `scripts/page-health-check.js` | **7 / 7** pages respond 200 |
| IQ-4 Protected route without a token (`POST /api/v1/legal-holds`) | **401** as expected; `GET /api/status` reports database ok |
| IQ-5 Environment variables in Vercel | **Owner check** (dashboard) |

## 5. Operational qualification (OQ), DEV, 2026-10-14

Run with `node scripts/oq-run.mjs` on a clean checkout of the production commit (`6817f77`). Unit tests ran locally;
integration tests ran against the DEV Supabase project.

| Item | Result |
|---|---|
| Report | `docs/validation/oq-report-2026-10-14.md` (code 6817f77); re-run after the Navigator fix: `oq-report-2026-10-14-rerun.md` (code 8a0356f) |
| Result | First run 625 / 626; re-run 625 / 626 with a different single failure. **1 open deviation** (DEV-2026-10-14-02); the runner reports FAIL on both. |
| Tests | 626 tests in 67 files (250 suites), started 2026-10-14 16:40 UTC. The one failure was a 30-second timeout in `health.test.ts`; re-run alone three times it passed 9/9 (1.9 s). See section 9. |
| End-to-end scripts | 37 scripts in `tests/e2e`, run at each part's release (OQ-3). Not re-run for this summary. |
| Mutation checks | Recorded in each part's release notes (OQ-4) |
| Authorization boundaries | Persona tests for: removed user, no study access, other organisation, inspector session, roles without the permission (`authorization-boundaries.test.ts` and per-module tests) |

The previous OQ report (2026-10-05, code `757db99`, 359/359) is superseded. Its requirement-ID correction note
still applies to that report.

## 6. Changes since the last OQ

Parts 14–35 and the header releases. Change log: `docs/validation/change-control.md`. Each part was released after:
- a build with zero type errors
- the pre-commit checks
- the full integration suite
- the affected end-to-end scripts
- a production migration dry run (where the part had a migration)
- IQ on production

Material changes with validation impact:
- **Part 32e:** sign-in and signature controls for 21 CFR 11.10(j), 11.100, 11.200(a)(1), 11.200(a)(3), 11.300(b)
  and 11.300(d).
- **Part 35:** study-level and leadership user management. It concerns logical access (11.10(d)); no existing
  access changed at release.

**Pending change:** Part 33d (PDF/A-2b renditions, EXP-03 and RET-04). It is built and committed locally, and the
DEV migration is applied. It will be released, with its own OQ (veraPDF validation script `scripts/pdfa-oq.mjs`),
once the converter service is hosted.

## 7. 21 CFR Part 11 position

From `docs/trust/part11-matrix.md`: **17 Met, 5 Partial**. The rest are Customer or N/A.

| Clause | Gap | Closes with |
|---|---|---|
| 11.10(a) | Validation package is not yet signed; the pilot PQ is not yet done | Section 8 signatures; pilot PQ |
| 11.10(c) | No recorded restore drill | Restore drill (PQ-12, REG-14) |
| 11.10(i) | No vendor training records | Training records for everyone with system access |
| 11.10(k) | Change control is a draft | Change control SOP approved |
| 11.30 | Exact encryption standards to be stated | Security architecture document, `docs/trust/security-architecture.md`, issued and approved |

## 8. Open items before the final validation summary

| # | Item | Owner | Target |
|---|---|---|---|
| 1 | Approve the validation plan, the protocol and this interim summary | System owner, QA | Before pilot start |
| 2 | Sign this OQ report and record IQ-5 | System owner, QA | Before pilot start |
| 3 | Restore drill with timed recovery (RTO ≤ 4 h, RPO ≤ 24 h), then the DR/BCP plan | System owner (drill), Trial360 (plan) | Before pilot start |
| 4 | AI accuracy study on held-out documents (DD-071). See the note after this table. | Trial360 | 2026-11-21 |
| 5 | Approve the SOPs: change control, release management, incident, access review, backup/restore, training | System owner, QA | Before pilot start |
| 6 | Release Part 33d (PDF/A) with its OQ | Owner hosts the converter; Trial360 releases | When hosted |
| 7 | Pilot PQ-1 to PQ-13 with signed user acceptance | Pilot customer, Trial360 | Pilot weeks 1–8 |
| 8 | Final validation summary | Trial360 drafts; system owner and customer QA sign | After the pilot |

Note on item 4: classification is the one AI capability on by default; production has recorded no AI recommendation
to date. Until the study is done, customers should keep AI switched off, or treat its suggestions as unvalidated aids.

## 9. Deviations

**DEV-2026-10-14-01 (Minor): closed.** In the full OQ run, the Health test "opening
Health runs the rules and returns the five dimensions" timed out at 30 seconds. Re-run alone it passed in 1.9 seconds.

Investigation (SOP-004) found a real performance fault, not test noise. The Navigator view, which Health and the
Navigator page both read, re-scanned all of a study's documents, with row-level security checks, once per expected
artifact. The database planner misestimated row counts, so the cost grew with artifacts × documents and with the size
of the database: about 1.6 s for a 40-document study on DEV, and potentially minutes for a real study. An earlier
reference-study timeout had the same cause.

Fix: planner statistics only (migration 20261125000001), with no data, schema or access change. Results:
- Navigator: 1,574 ms → 63 ms on DEV
- the affected suites: 78/78
- PROD IQ: 242/242

In the full OQ re-run on 8a0356f, the Health test passed in 2.6 s; the deviation is closed.

**Open: DEV-2026-10-14-02 (Minor).** In the re-run, the authorization-boundaries control test ("the study lead sees
the same channels") got HTTP 500 from Health late in the run. Re-run alone, it passed 7/7 twice.

DEV query statistics show stalls on trivial statements, for example a primary-key read peaking at 5.7 s against a
mean of 8 ms. Signed-in requests on DEV have an 8-second statement timeout. The suspected cause is DEV database
capacity under the full suite, not a product fault, but this is not yet confirmed.

Next steps:
- reset the DEV statistics
- re-run the OQ
- check the DEV compute size

The production IQ is unaffected (242/242).

Deviations closed since the last OQ:
- Mis-cited requirement IDs: corrected 2026-10-11 (change log).
- Access gaps AZB-09, AZB-11 and CCP-06: fixed in Part 26.

## 10. Conclusion (interim)

The production release of 2026-10-14 is installed as specified: IQ 241/241. Its functions operate as specified on
the automated OQ (section 5), with one open Minor deviation (section 9). The first deviation found, a real Navigator performance fault, is fixed
and closed. Of the 214 Baseline requirements, 200 are verified by test, and the gaps are known and
stated. TMF360 is ready for a controlled pilot once items 1–3 and 5 in section 8 are closed and deviation DEV-2026-10-14-02 is closed.

This summary does not release TMF360 for GxP production use. That decision follows the pilot PQ and the final
summary.

| Role | Name | Signature | Date |
|---|---|---|---|
| Prepared by (vendor) | | | |
| System owner | | | |
| QA reviewer | | | |
