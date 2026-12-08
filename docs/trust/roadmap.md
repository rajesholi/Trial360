# TMF360 — Product roadmap (24 months) and TMF Standard Model V1 commitment

| | |
|---|---|
| Status | **Draft — dates and commitments need system owner approval before sharing.** Prepared 2026-10-12 |
| Period | Q4 2026 – Q3 2028 |

Items marked *Recommended* are proposals for the owner to confirm. Delivered items are released under change control
with release notes stating their validation impact.

## Q4 2026 — Evidence and Part 11 hardening
- Trust Library: due-diligence evidence documents, release notes with validation impact in the product, public
  trust page, status endpoint (Part 32).
- Part 11 hardening: e-signature acknowledgement, user ID and password at the first signature of a session,
  account lockout with administrator alerts, password expiry setting (Part 32e, by 2026-11-14).
- Intake e-mail connected to the production mail provider.
- PDF/A renditions for export and archive (converter service: owner decision).
- Done 2026-10-12: eTMF-EMS v1.0.2 conformance; document check-out / check-in; study product type with a medical
  device document-type pack (Part 33).

## H1 2027 — Enterprise operations
- Dedicated EU deployment option (data residency per customer). *Recommended.*
- SOC 2 Type I report, then the SOC 2 Type II observation period. *Owner action.*
- Configurable inspection readiness checklists per inspection type (HLT-07).
- Adoption of the CDISC TMF Standard Model V1 (see commitment below).

## H2 2027 — Integrations and reporting
- Custom report builder (RPT-05).
- First CTMS and EDC connectors, chosen with customers, built on the documented ingestion API (MIG-10).
- Sponsor–site exchange with eISF reconciliation (Part 10, currently on hold).

## H1 2028 and later
- Expanded AI capabilities with published accuracy per capability, each off by default.
- Further integrations on customer demand.

## TMF Standard Model V1 commitment (*Recommended wording for owner approval*)
TMF360 already supports more than one taxonomy version per organisation, pins every study to one version, and
migrates a study between versions with a reviewed mapping (one-to-one, split, merge, retired) and a full audit trail
(RM-04, RM-05, `tests/integration/taxonomy-migration.test.ts`). Trial360 commits to:
1. deliver the TMF Standard Model V1 as a new taxonomy version within **six months** of its final publication by
   CDISC;
2. provide the mapping from Reference Model v3.3.1 and the study migration tool **at no additional licence cost**;
3. keep existing studies on v3.3.1 until the customer chooses to migrate them, so validated studies are not changed
   without the customer's change control;
4. state the validation impact of the new version in the release notes.

## Approval

| Role | Name | Signature | Date |
|---|---|---|---|
| System owner | | | |
