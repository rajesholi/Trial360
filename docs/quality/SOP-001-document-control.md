# SOP-001 Document control and records

| | |
|---|---|
| Version | 0.1 draft, 2026-10-14 |
| Owner | System Owner |
| Approver | QA reviewer |

## 1. Purpose
Controls how Trial360's quality documents and records are written, approved, changed, distributed and kept, so the
current version is always clear and every earlier version can be retrieved.

## 2. Scope
**Controlled documents:**
- SOPs (`docs/quality/`)
- validation documents (`docs/validation/`)
- trust and evidence documents (`docs/trust/`, `docs/enterprise/`)
- part plans (`docs/partN-plan.md`)
- the API conventions

**Records:**
- IQ and OQ results
- release records
- incident and CAPA records
- training records
- supplier assessments

Customer data held in TMF360 is not covered. It is governed by the product's own controls and by each customer's
contract.

## 3. Procedure

### 3.1 Storage and versions
1. Controlled documents are Markdown or CSV files in the TMF360 git repository (GitHub). Git keeps
   every version with the author, the time and the change. This history is the document's revision history.
2. Each controlled document carries a header table with its status (Draft / Approved / Superseded), its version,
   and its owner.
3. Draft changes are made on the main branch, or a branch merged into main, in a commit whose message says what
   changed and why.

### 3.2 Approval
4. A document becomes **Approved** when the approver signs the approval record for that version. The approval record
   is a signed PDF of the document (electronic signature through a Part 11–capable signing service, or a wet
   signature that is scanned). It is filed in the quality records folder (3.4) and noted in the document's header
   table with the commit it was approved at.
5. The author never approves their own document.

### 3.3 Changes and distribution
6. Changing an approved document needs a new version and a new approval. Minor corrections (typos, broken
   references) may be batched into the next review.
7. When a document is superseded, its header says so and names the replacement. The old version stays in git
   history.
8. **Distribution.** Staff read documents in the repository. Customers receive documents, under NDA, as a dated
   evidence pack made by `scripts/trust-pack.mjs`, which records a SHA-256 hash of each file in a manifest. Printed or
   exported copies are uncontrolled unless they come from the evidence pack.

### 3.4 Records
9. **Quality records folder.** Signed approvals, signed IQ/OQ reports, incident and CAPA records, training records
   and supplier assessments are kept in a dedicated access-controlled folder. They are named
   `<YYYY-MM-DD>_<type>_<subject>`. Records generated in the repository (OQ reports, the traceability matrix, the
   change log) stay in git as well.
10. **Retention.** Quality records are kept for the life of the TMF360 service plus 5 years, or longer if a customer
    contract requires it. They are never destroyed while any customer's records in TMF360 are under retention.

## 4. Records produced
Approval records; the document register (`docs/quality/README.md`); git history.

## 5. References
21 CFR 11.10(k); EU GMP Annex 11 §4, §7; GAMP 5 (2nd ed.).
