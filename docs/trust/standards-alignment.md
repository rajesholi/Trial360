# TMF360 — Standards alignment statement

| | |
|---|---|
| Status | **Draft** for system owner review. Prepared 2026-10-12 |
| Scope | How TMF360 supports a sponsor or CRO in meeting the standards below for its Trial Master File |

**What this statement is.** Compliance with these standards is a property of the sponsor's or CRO's quality system
and trial conduct, not of software alone. This statement describes the system controls TMF360 provides, the
evidence for them, and what remains the customer's responsibility. References to clause numbers are only given
where they are stable; the standards' own text governs.

## Summary

| Standard | TMF360 position |
|---|---|
| CDISC TMF Reference Model v3.3.1 | **Native.** Delivered as the first taxonomy version; zones, sections and artifacts drive the file plan, Navigator, expected documents and exports |
| TMF Standard Model V1 (successor) | **Prepared.** Studies are pinned to a taxonomy version and can be migrated with a version mapping; adoption commitment in `roadmap.md` |
| eTMF Exchange Mechanism Standard (EMS) | **Conforms to v1.0.2.** Export and import validated against the current official schema (release 22.1), including three-part Reference Model versions |
| 21 CFR Part 11 | See `part11-matrix.md`: 17 clauses met, 5 partly met with actions, 3 customer procedures, 2 not applicable |
| EU GMP Annex 11 | See `annex11-alcoa.md` |
| ICH E6(R3) | **Supported** — see below |
| EU Clinical Trials Regulation 536/2014 | **Supported** — retention for 25 years without purge; complete TMF available to inspectors |
| ISO 14155 (medical devices, GCP) | **Supported** — device study profile and device document-type pack; see below |
| EU MDR 2017/745 (clinical investigations) | **Supported** — see below |
| GAMP 5 (2nd ed.) / FDA CSA | **Applied** in the validation approach (`docs/validation/validation-plan.md`) |
| GDPR / HIPAA | Controls in the product; DPA and BAA are contract documents (see question bank) |

## ICH E6(R3)

| E6(R3) expectation | TMF360 support | Evidence |
|---|---|---|
| Essential records are identified, filed contemporaneously and kept complete | Expected-document plans per study, country and site; completeness and timeliness tracking; server time stamps | PLC-01 PLC-06 RPT-03 DI-09 |
| Risk-proportionate quality management and oversight | Explainable risk scoring, oversight activities completed with signatures, health and readiness dimensions | RSK-04 OVS-02 HLT-01 |
| Computerised systems are validated, fit for purpose, with access control, audit trail and data integrity | Validation package, access control, hash-chained audit trail, file hashing | REG-11 REG-17 DI-08 DI-01 |
| Records are accessible to monitors, auditors and inspectors | Inspection Mode with scope, read-only access and activity log; exports | INS-01 INS-03 INS-08 EXP-02 |
| Sponsor oversight of delegated activities (CROs) | CRO access limited to named studies, with expiry; all activity audited | ENT-06 USR-07 |
| Blinding and confidential information protected | Blinded documents hidden from users without unblinded rights | REG-10 USR-05 |
| Records retained for the required period | Retention policies, legal hold, no purge, archive package | RET-01 RET-02 RET-04 |

Customer responsibility: TMF plan and SOPs, QC criteria, oversight decisions, and the retention period that applies
to each trial.

## EU Clinical Trials Regulation 536/2014
- TMF content kept for **at least 25 years** after the end of the trial: retention policies per study and legal
  holds; TMF360 never purges records (RET-01, RET-02, REG-07).
- TMF readily available and directly accessible to inspectors: Inspection Mode and full export (INS-01, EXP-02).

## ISO 14155 and EU MDR (medical device clinical investigations)

| Expectation | TMF360 support | Status |
|---|---|---|
| The standard's essential clinical investigation documents are kept by sponsor and site | Reference Model v3.3.1 artifacts carry device-study applicability; organisation-specific document types map device documents (e.g. investigational device accountability and reconciliation records, explant records, IDE / CE marking documentation) to the standard structure | **Met** — studies have a product type (drug, biologic, device, combination); device studies expect the two device-only artifacts; a device document-type pack maps IDE, competent authority, CE, IFU, accountability, serial number, maintenance and explant records to the standard |
| Device accountability and reconciliation documented | Filed and controlled as TMF records with QC, signatures and completeness tracking; TMF360 does not run device accountability itself (an operational site process) | **Partial** |
| Documentation retained for the required period (MDR: at least 10 years after the investigation, 15 years for implantable devices) | Retention policies per study; no purge | **Met** |
| Documentation available to competent authorities and notified bodies | Inspection Mode and export | **Met** |
| GCP, monitoring and safety reporting | Monitoring and safety documents filed in the TMF structure; TMF360 is not a safety database or EDC | **Customer / other systems** |

## TMF Reference Model and EMS
- Reference Model v3.3.1 delivered as data (`lib/taxonomy/tmf-rm-3.3.1.json`) with stable artifact IDs; display
  numbering follows each study's taxonomy version (RM-02, RM-03, RM-04).
- EMS export and import (MIG-08, MIG-09): exchange files validated against the official schema in
  `tests/integration/tmf-exchange.test.ts`; notes in `docs/standards/etmf-ems/README.md`.

## Approval

| Role | Name | Signature | Date |
|---|---|---|---|
| System owner | | | |
