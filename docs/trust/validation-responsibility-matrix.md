# TMF360 — Validation responsibility matrix (vendor and customer)

| | |
|---|---|
| Status | **Draft** for system owner and customer QA review. Prepared 2026-10-12 |
| Approach | GAMP 5 (2nd ed.) and FDA Computer Software Assurance: the vendor's validation evidence is leveraged; the customer focuses on intended use and its own configuration |
| Attach to | The Quality Agreement with each customer |

R = responsible (does the work) · A = approves · C = consulted · I = informed

| # | Activity | Vendor (Trial360) | Customer | Vendor deliverable / evidence |
|---|---|---|---|---|
| 1 | Supplier assessment / audit of the vendor | C | R, A | Question bank answers, evidence pack, audit access per Quality Agreement |
| 2 | User requirements for the customer's intended use | C | R, A | Product requirements (`docs/validation/requirements.csv`) as a starting point |
| 3 | Product requirements, design and traceability | R, A | I | Traceability matrix, design plans |
| 4 | Risk assessment of the product | R, A | C | Validation plan risk table |
| 5 | Risk assessment of the customer's use and configuration | C | R, A | — |
| 6 | Installation qualification (IQ) of the hosted system | R, A | I | `scripts/iq-check.sql` result per release |
| 7 | Operational qualification (OQ) of product functions | R, A | I (may review) | OQ report per release; automated test suites |
| 8 | Configuration of the customer's TMF (taxonomy version, plans, document types, fields, workflow, roles) | C (implementation support) | R, A | Configuration exports; audit trail of configuration changes |
| 9 | Performance qualification / user acceptance test for intended use | C (test scripts, support) | R, A | PQ scenarios in `docs/validation/iq-oq-pq-protocol.md`, pilot plan |
| 10 | Data migration verification | R (tools, reconciliation report) | A | Import dry run, reconciliation and signed acceptance records |
| 11 | Validation summary for the customer's use | C | R, A | Vendor validation summary per release |
| 12 | Release change control and regression testing | R, A | I | Release notes with validation impact (none / low / re-test) |
| 13 | Customer re-test after a release with impact | C | R, A | Affected requirements listed in the release notes |
| 14 | Customer configuration change control | C | R, A | Audit trail; reasons required on configuration changes |
| 15 | Access management (who gets which access) | I | R, A | User list export, access audit trail |
| 16 | Periodic review of the validated state | R (product) | R (use) | IQ each release; question bank re-verification every 180 days |
| 17 | Backups, restore and disaster recovery | R, A | I | Restore drill report; DR/BCP plan |
| 18 | Incident management and notification | R | I (C for impact) | Incident response procedure |
| 19 | Security testing (penetration test) | R, A | I | Penetration test summary letter |
| 20 | Training of vendor staff | R, A | I | Training records |
| 21 | Training of customer users and SOPs (incl. e-signature policy, Part 11 §11.10(j), §11.100) | C (materials) | R, A | Training environment, user guides |
| 22 | Inspection support | R (SME support per contract) | R (host) | Inspection Mode, audit trail exports |
| 23 | Retention, archive and exit | R (tools, export) | A | Archive package, full export, certificate of deletion per contract |

## Approval

| Role | Name | Signature | Date |
|---|---|---|---|
| System owner (vendor) | | | |
| Customer QA | | | |
