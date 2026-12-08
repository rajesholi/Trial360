# TMF360 — EU GMP Annex 11 matrix and ALCOA+ mapping

| | |
|---|---|
| System | TMF360 (Trial360 OS), electronic Trial Master File |
| Status | **Draft** for system owner and customer QA review. Prepared 2026-10-12 |
| Related | 21 CFR Part 11 matrix (`part11-matrix.md`), validation plan, traceability matrix |

Annex 11 is written for GMP; for clinical trial systems it is applied through ICH E6(R3) and the EMA guideline on
computerised systems and electronic data in clinical trials. Status terms and responsibility columns are the same as
in the Part 11 matrix.

## Annex 11

| Section | Requirement (summary) | How TMF360 meets it | Resp. | Evidence | Status |
|---|---|---|---|---|---|
| Principle | Replacing a manual process must not reduce quality, process control or quality assurance | Workflow, QC and completeness controls are enforced by the system rather than by convention. | Shared | WFL-01 QC-04 PLC-06 | **Met** |
| 1 Risk management | Risk management across the lifecycle, considering patient safety, data integrity and product quality | Risk table in the validation plan maps each risk to a control and test evidence. | Vendor | `docs/validation/validation-plan.md` | **Partial** — plan is a draft |
| 2 Personnel | Cooperation between process owner, system owner, QA and IT; appropriate qualifications | Roles defined in the validation plan; training environment for users. | Shared | PLT-05; `docs/validation/validation-plan.md` | **Partial** — vendor training records pending |
| 3 Suppliers and service providers | Formal agreements; supplier assessment based on risk; documentation available to inspectors | Subprocessors assessed with risks and controls; Quality Agreement with each customer. | Shared | `docs/enterprise/vendor-risk-assessment.md` | **Partial** — provider rows to be verified; Quality Agreement being drafted |
| 4 Validation | Lifecycle validation, user requirements, traceability, supplier assessment, test methods, data migration verification | 214 requirements traced to design, code and tests (201 verified by test); IQ at each release; OQ automated; PQ reference study; migrations with dry run, reconciliation and signed acceptance. | Shared | REG-11 REG-15 MIG-03 MIG-05; `docs/validation/traceability-matrix.md` | **Partial** — signatures and pilot PQ pending |
| 5 Data | Built-in checks for correct and secure entry and processing of data exchanged with other systems | Server re-hash of every file; schema validation of every API request; EMS packages validated against the official schema; intake duplicate checks. | Vendor | DI-01 STG-05 MIG-08 MIG-10 | **Met** |
| 6 Accuracy checks | Additional checks for critical data entered manually | Required fields per document type; QC review before a document becomes Final; title patterns; consistency rules. | Vendor | RM-06 QC-04 HLT-05 | **Met** |
| 7.1 Data storage | Data secured physically and electronically; accessibility, readability and accuracy checked over the retention period | Access control on every table and file; private storage; scheduled integrity re-checks of stored files. | Shared | REG-17 DI-07 | **Met** |
| 7.2 Backups | Regular backups; integrity and ability to restore checked during validation and periodically | Managed daily database backups. | Shared | REG-14; `docs/enterprise/sla.md` | **Partial** — restore drill to be recorded |
| 8 Printouts | Clear printed copies; for batch release, indicate changed data | Viewer printing and downloads are logged; reports show the current state with metadata versions available. | Vendor | REG-06 | **Met** (batch release not applicable) |
| 9 Audit trails | Risk-based audit trail of GMP-relevant changes and deletions with reason; available, convertible and regularly reviewed | Audit trail of every change with reason; exportable; the customer reviews it per their SOP. | Shared | REG-01 DI-05 RPT-01 RPT-02 | **Met** (review frequency is the customer's) |
| 10 Change and configuration management | Changes made in a controlled manner per a defined procedure | Change-control procedure; release gated by tests; configuration changes need a reason and are audited. | Shared | SIG-04; `docs/validation/change-control.md` | **Partial** — SOP approval pending |
| 11 Periodic evaluation | Periodic evaluation that the system remains validated | IQ run at each release; scheduled integrity re-checks; this matrix and the question bank are re-verified at least every 180 days (automated check). | Shared | DI-07; `scripts/iq-check.sql`, `scripts/trust-check.mjs` | **Partial** — formal periodic review report to be defined |
| 12 Security | Physical and logical controls restricting access to authorised persons; extent depends on criticality | Personal accounts, row-level security, study/site/section access, two-factor sign-in, idle sign-out, inspector sessions with access codes. | Shared | REG-03 USR-08 PLT-01 PLT-06 | **Partial** — account lockout with administrator alerts built (Part 32e); independent penetration test pending |
| 13 Incident management | Incidents reported and assessed; root cause identified and used for corrective and preventive action | Incident response procedure with severity, client notification and post-incident review. | Shared | `docs/enterprise/incident-response.md` | **Partial** — procedure is a draft |
| 14 Electronic signature | Same impact as handwritten within the company; permanently linked; include time and date | Signatures re-check the password, record meaning and server time, and are bound to the file version and its hash. | Vendor | SIG-01 SIG-02 REG-05 | **Met** — users accept the electronic signature statement before their first signature; user ID and password at the first signature of each session (Part 32e) |
| 15 Batch release | Certification of batches by a Qualified Person | Not applicable to a TMF. | — | — | **N/A** |
| 16 Business continuity | Provisions for continuity of critical processes in case of breakdown | Hosting on managed platforms with backups; export of complete TMF at any time. | Shared | EXP-02 RET-05 | **Partial** — DR/BCP plan follows the restore drill |
| 17 Archiving | Archived data checked for accessibility, readability and integrity; changes to the system must keep archived data retrievable | Signed archive package with every version, metadata, audit trail and signatures; retention and legal holds; records never purged; studies pinned to a taxonomy version so later model changes keep them readable. | Shared | RET-01 RET-02 RET-04 RM-04 | **Partial** — PDF/A renditions planned |

## ALCOA+

| Principle | Meaning | How TMF360 supports it | Evidence |
|---|---|---|---|
| Attributable | Who created or changed data, and when | Personal accounts; every change and signature records the user and server time. | REG-01 REG-03 REG-05 |
| Legible | Readable and understandable for the retention period | Built-in viewer for PDF, images and Office files; derived PDF renditions; human-readable exports. | REG-06 DI-04 |
| Contemporaneous | Recorded at the time of the activity | Receipt, filing, QC and signature times are set by the server at the moment they happen. | DI-09 |
| Original | The first capture, or a certified copy | Files stored once, never overwritten, identified by hash; certified copies identified as such. | DI-01 REG-09 |
| Accurate | Correct, with changes documented | Required fields, QC before Final, coded reasons for changes, metadata corrections as new versions. | RM-06 QC-02 DI-03 DI-05 |
| Complete | Nothing missing, including repeats and changes | Expected-document plans and completeness; all versions and the full audit trail kept. | PLC-06 DI-02 REG-02 |
| Consistent | Chronological, consistent sequence of events | Workflow sequencing enforced; consistency rules for dates and duplicates; hash-chained audit trail. | WFL-01 HLT-05 DI-08 |
| Enduring | Lasting for the retention period | Retention policies, legal holds, no purge, signed archive package, scheduled integrity checks. | RET-01 RET-02 DI-07 |
| Available | Accessible for review and inspection when needed | Search, reports, exports, Inspection Mode with request queue. | NAV-07 RPT-02 INS-07 |

## Approval

| Role | Name | Signature | Date |
|---|---|---|---|
| System owner | | | |
| Customer QA | | | |
