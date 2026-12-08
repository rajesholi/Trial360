# SOP-002 Computerised system validation

| | |
|---|---|
| Version | 0.1 draft, 2026-10-14 |
| Owner | System Owner |
| Approver | QA reviewer |

## 1. Purpose
Keeps TMF360 in a validated state, from first release through every change to retirement, using a risk-based
approach (GAMP 5 2nd ed., FDA Computer Software Assurance).

## 2. Scope
TMF360 as hosted by Trial360. The customer validates its own intended use and configuration; the split is in
`docs/trust/validation-responsibility-matrix.md`.

## 3. Validation deliverables

| Deliverable | Location | When |
|---|---|---|
| Validation plan | `docs/validation/validation-plan.md` | Once; revised when scope or approach changes |
| Requirements (URS) | `docs/validation/requirements.csv` (Baseline wording) | Changed only under SOP-003 |
| Design | `docs/partN-plan.md`, migrations, `docs/api-conventions.md` | Per part |
| Risk assessment | Validation plan §5; per-part plan for new risks | Per part |
| Traceability matrix | `node scripts/traceability.mjs` → `traceability-matrix.md/.csv` | Each release |
| IQ | `scripts/iq-check.sql` on each environment; page health check; unauthenticated probe | Each release, on PROD |
| OQ | `node scripts/oq-run.mjs` → `oq-report-<date>.md`; `tests/e2e/*.mjs` | Each release with functional change |
| PQ | `tests/integration/reference-study.test.ts`; pilot scenarios PQ-1 to PQ-13 | Reference study each OQ; pilot once per customer |
| Validation summary | Interim per release with Re-test impact; final after the pilot | See 4.4 |

## 4. Procedure

### 4.1 Requirements and risk
1. New or changed requirements are written in the part plan with their requirement IDs. A new ID is added to
   `requirements.csv`, and its coverage note to `coverage-notes.csv`.
2. **Risk.** Each part plan states whether the change touches a GxP control: the audit trail, electronic
   signatures, access, workflow guards, record integrity, or retention. A change that touches one gets:
   - negative tests (who must be refused)
   - a mutation check: the guard is removed and the tests must fail

### 4.2 Testing
3. **Every release** runs:
   - the unit and integration suites (DEV database only)
   - the affected end-to-end scripts
   - the authorization-boundary persona tests

   A failed test blocks the release (SOP-003).
4. **IQ on production** runs after every deployment. Every row must be PASS. The count of checks and the result go
   in the release record.
5. **OQ.** It runs for every release with functional change. The report is reviewed and signed by the developer
   (executed by) and the QA reviewer (reviewed by). The traceability matrix is regenerated, and any change in a
   requirement's status is explained in the change log.

### 4.3 Deviations
6. A test failure found during qualification, or an unexpected result, is a deviation. It is handled under
   SOP-004 and retested before acceptance.

### 4.4 Summaries
7. **Interim summary.** Written when a release has Re-test impact, or when a customer asks for the current state.
   It covers IQ, OQ, traceability, the Part 11 position, and open items with owners.
8. **Final summary.** Written after the pilot PQ. Signed by the System Owner and the QA reviewer, and by customer
   QA where the customer is a party.

### 4.5 Periodic review
9. Once a year, and before each new customer's pilot, the System Owner reviews:
   - incidents and CAPA
   - open "Partial" and "Not built" requirements
   - supplier changes
   - the question bank: every answer is re-verified at least every 180 days (`scripts/trust-check.mjs`)

   The outcome is recorded: validated state confirmed, or actions raised.

### 4.6 Retirement
10. Retiring TMF360, or a module, follows the exit and archiving policy (`docs/trust/exit-and-archiving.md`).
    Records are delivered or archived in a readable form before any system is switched off.

## 5. Records produced
Signed IQ/OQ reports; traceability matrix per release; validation summaries; periodic review records.

## 6. References
21 CFR 11.10(a); EU GMP Annex 11 §4; ICH E6(R3) computerised systems; GAMP 5 (2nd ed.); FDA CSA guidance.
