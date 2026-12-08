# SOP-004 Deviations, defects and CAPA

| | |
|---|---|
| Version | 0.1 draft, 2026-10-14 |
| Owner | System Owner |
| Approver | QA reviewer |

## 1. Purpose
Records, investigates and closes anything that departs from a procedure, a specification or an expected test result.
Corrective and preventive actions (CAPA) stop it happening again.

## 2. Scope
- Deviations from these SOPs
- Test failures during qualification (IQ, OQ, PQ)
- Defects found in production by Trial360 or reported by customers
- Audit and inspection findings about Trial360
- Release rollbacks

Incidents are handled under SOP-005 and feed into this SOP for CAPA.

## 3. Classification

| Class | Meaning | Examples | Target to close |
|---|---|---|---|
| Critical | Could affect record integrity, attributability, access control, signatures or the audit trail, or patient safety through the TMF | Audit chain check fails; a user sees another study's record; a signature not bound to its file | Contain within 1 working day; CAPA within 30 days |
| Major | A GxP function is wrong but a control still holds, or there is a workaround | A report count is wrong; a QC step can be skipped by a guard the UI does not show | 30 days |
| Minor | No GxP effect | Display fault; wording | Next suitable release |

## 4. Procedure

### 4.1 Record and contain
1. **Record.** Within 1 working day of discovery, record the deviation in the issue tracker (a private tracker; never a public
   one, because deviations can describe weaknesses). Include:
   - what was expected and what happened
   - where
   - when (UTC)
   - who found it
   - the evidence: test output, screenshots, audit-trail extracts
2. **Contain.** Critical deviations are contained at once. Examples:
   - disable the feature or the switch
   - block the route
   - pause the scheduled job

   Data and audit records are never deleted or altered to contain a deviation.

### 4.2 Investigate
3. **Investigate the root cause.** Use five whys or an equivalent. Ask which control failed or was missing: a test,
   a guard, a review, the procedure.
4. **Assess the impact.** Determine:
   - which organisations, studies and records were affected, and for what time window (from the audit trail)
   - whether customers must be told. Critical deviations that affected customer data are also incidents
     (SOP-005).

### 4.3 CAPA and closure
5. **CAPA.**
   - **Correction:** fix the thing.
   - **Corrective action:** fix the cause.
   - **Preventive action:** for example, a new test that would have caught it, a mutation check, a new IQ check,
     or an SOP change.

   Code changes follow SOP-003.
6. **Verify effectiveness.** Before closing, show that the fix holds: the new test fails without the fix and passes
   with it, and the IQ check passes.
7. **Close.** The QA reviewer approves the closure of Critical and Major deviations. A deviation found during
   qualification is listed in that validation summary.

## 5. Trending
The periodic review (SOP-002 §4.5) looks at all deviations of the period for repeated causes.

## 6. Records produced
Deviation records with root cause, impact, CAPA and closure approval; links to the fixing commits and tests.

## 7. References
EU GMP Annex 11 §13; ICH Q10 (CAPA); 21 CFR 11.10(a).
