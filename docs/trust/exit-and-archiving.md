# TMF360 — Data ownership, export, exit and long-term archiving

| | |
|---|---|
| Status | **Draft** for system owner and counsel review. Prepared 2026-10-12. Contract terms (cost, timeline, deletion) are recommendations until agreed |
| Related | Standards alignment (retention), security architecture, question bank DD-083, DD-101 to DD-107 |

## Data ownership
The customer owns all trial data it stores in TMF360: documents, metadata, audit trail, signatures and configuration.
Trial360 processes it only to provide the service (stated in the master services agreement and the DPA).

## What an export contains (available at any time, not only at exit)
A study export or archive package is a ZIP produced as a background job by an authorised user, logged in the audit
trail. Download links work for 7 days and every download is recorded.

| Content | Format |
|---|---|
| Every file version, in the Reference Model folder structure (study / zone / section / artifact) | Original format as received (PDF, Office, images) |
| Document metadata, including metadata history | Excel (Office Open XML, `.xlsx`) |
| Full audit trail with sequence numbers and hash chain values | Excel |
| Electronic signatures and QC decisions (signer, time, meaning, file SHA-256) | Excel |
| Manifest: every file with its SHA-256, package details, approval signature | JSON |
| Exchange package per the CDISC eTMF Exchange Mechanism Standard | XML (`exchange.xml`) with files |

**Large studies arrive in parts (Fix 11).** A package is split into ZIP parts so each fits the storage upload limit
(part size = the smaller of 500 MB and 90 % of the limit). Each part is a complete ZIP with the same folder layout and
its own `manifest-part-<n>.json`; a document and all its versions always stay in one part. The **last part** holds
`manifest.json` (every file of every part, with its SHA-256 and part number, and the SHA-256 of each earlier part),
`metadata.xlsx` and the package records. TMF360 records the SHA-256 of every part, and each part's download is
audited. To verify: download every part, check each part's SHA-256 against TMF360, then check every file against
`manifest.json`. A study small enough for one part gets one ZIP, exactly as before. EMS exchange packages stay one
file (the standard defines a single package), so a very large EMS handover is split by scope.

Archive and transfer packages need an electronic signature to start and record it in the package
(`TRANSFER-RECORD.txt` for transfers). Evidence: EXP-02, EXP-04, MIG-09, RET-04, RET-05, SIG-05;
`lib/api/exporter.ts`, `lib/api/ems.ts`, `tests/integration/reports-exports.test.ts`,
`tests/integration/retention-archive.test.ts`, `tests/integration/tmf-exchange.test.ts`.

Not yet available: PDF/A renditions of documents (roadmap Q4 2026). CSV is not produced; the `.xlsx` files are an
open standard (ISO/IEC 29500) and can be saved as CSV.

## Exit process (*recommended contract terms*)
1. **Notice.** The customer gives notice of termination; access continues unchanged until the end date.
2. **Export.** The customer runs exports itself at any time. On request Trial360 produces a complete export of all
   studies within **30 days** of the request, at **no additional cost** for one complete export.
3. **Verification.** The customer checks file counts and SHA-256 hashes against the manifest; Trial360 assists.
4. **Transition assistance.** Mapping support for the receiving system (EMS package or ZIP), at agreed daily rates
   beyond the included export.
5. **Read-only period.** **90 days** of read-only access after the end date.
6. **Deletion.** After the read-only period, customer data is deleted from production and, as backups expire, from
   backups; Trial360 issues a **certificate of deletion** listing what was deleted and when. Legal holds requested
   by the customer are honoured first.

## Long-term archiving (retention up to 25 years)
- Each study has a retention policy (start trigger and period) and can be placed under legal hold; TMF360 never
  purges records (RET-01, RET-02, REG-07).
- Closed studies are read-only; an archive package with every version, metadata, audit trail and signatures can be
  produced and verified by hash at any time.
- Studies are pinned to their taxonomy version, so later Reference Model versions do not change archived studies.
- Continuity if Trial360 ceases trading: source-code and data escrow with named release triggers (owner action, see
  question bank DD-093).
- Pricing for archived (closed) studies after year 5: to be stated in the price schedule (owner action).

## Approval

| Role | Name | Signature | Date |
|---|---|---|---|
| System owner | | | |
| Counsel | | | |
