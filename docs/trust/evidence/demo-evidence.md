# Demonstration evidence: TMF RM structure, full export, EMS transfer

Client-neutral evidence for due-diligence knockouts KO-1 (TMF Reference Model structure), KO-4 (data export in open
formats, demonstrated) and KO-6 (EMS transfer without metadata loss). Produced by an automated, repeatable run on the
DEV environment (same code as production, separate database):

```
EVIDENCE=1 EVIDENCE_DOCS=150 EVIDENCE_KB=200 npx vitest run --project evidence
```

Test: `tests/evidence/demo-evidence.evidence.ts`. Raw numbers: `demo-evidence-<date>.json` in this folder.
The run builds a study of 150 Final documents (about 200 KB each, 30 MB) spread across all 11 zones and 142 artifacts
of TMF RM 3.3.1, then exercises the same API routes the application uses. Nothing is mocked.

## Results (run of 2026-11-04, DEV)

| Check | Result |
|---|---|
| **KO-1** Study taxonomy | TMF Reference Model 3.3.1: 11 zones, 48 sections, 250 artifacts. Demo study used all 11 zones, 142 artifacts. |
| **KO-1** Export folders follow RM numbering | 150 of 150 files in `study / NN zone / NN.NN section / NN.NN.NN artifact /`. 0 exceptions. |
| **KO-4** Full ZIP export (Final documents) | 150 of 150 files, byte-identical to the stored originals (SHA-256), with `metadata.xlsx` (Office Open XML). 22.8 MB in 21 s. |
| **KO-4** Signed transfer package (exit) | 150 files, `manifest.json` SHA-256 for every file (0 mismatches), `audit-trail.xlsx`, `signatures.xlsx`, `metadata.xlsx`, `TRANSFER-RECORD.txt`; approved by electronic signature. 16 s. |
| **KO-6** EMS exchange file | 150 objects; 0 errors against the published EMS XSD; 0 errors against the EMS rules check. |
| **KO-6** Transfer into a second organisation | 150 of 150 records filed after server re-hash, dry run, reconciliation and signed acceptance. 0 skipped. EMS export 48 s; receiving side 256 s in total. |
| **KO-6** Metadata loss, field by field | 0 lost for: record, file bytes, Final status, artifact, title, version, effective date, expiry date, site, country, provenance. |
| Audit trail | Hash chain verified intact in both organisations after the run. |

## Problems the runs found, and what was done (2026-11-03/04)

1. **Expiry date was lost in an EMS transfer.** The exchange file carried `OBJECTEXPIRYDATE`, but the importer did not
   read it, so 4 of 4 expiry dates in the first run arrived empty. That would fail KO-6 ("failed with metadata loss").
   Fixed: the importer reads it and the import flow files it (`lib/api/ems.ts`, migration
   `20261217000001_import_expiry_date.sql`). The same fix covers expiry dates in CSV migration batches.
2. **Exports fetched files one at a time** (about 2 documents per second on DEV). They now fetch 8 at a time, about
   7–8 documents per second on DEV; package contents and order are unchanged.
3. **Receiving a large transfer was slow** (Fix 8, 2026-11-04). Timing showed the signed acceptance itself takes about
   1 second; the time went into one-by-one steps around it. EMS export, loading an EMS package and marking files
   verified now work 8–10 at a time. Re-run with 240 documents (`demo-evidence-2026-11-04-240docs.json`): EMS export
   16 s (was 48 s for 150), load package 22 s (was 59 s for 150), all 5 checks passed, 0 fields lost.
4. **Packages over about 50 MB could not be stored** (Fix 11, 2026-11-04). A run of 600 documents (about 91 MB)
   failed at the last step: the storage service's upload limit (provider default 50 MB) applies to each finished
   package. Exports now stop early with a clear message when a package would exceed the limit.
5. **Multi-part packages** (Fix 11, built 2026-11-11). ZIP, archive and transfer packages are split into ZIP parts
   that each fit the limit. Re-run with 600 documents of 200 KB (`demo-evidence-2026-11-11.json`): full ZIP export
   **600 of 600 files byte-identical, 3 parts, 91 MB, 146 s**; signed transfer package 600 files, 3 parts,
   0 manifest mismatches, 75 s; KO-1 checks passed; audit chains intact. The EMS export of the same 600 documents still
   fails by design: an EMS package is one file (the standard defines one exchange package) and DEV keeps the default
   50 MB limit.

## Limits to state openly

- **Package size:** ZIP, archive and transfer packages split into parts automatically (Fix 11), up to 2,000
  documents per package. An **EMS** package is one file and must fit the storage upload limit, **currently about
  50 MB** (roughly 250 documents of 200 KB); a larger EMS handover is sent as several packages by scope until the
  limit is raised.
- **Time:** each request has 300 seconds, and a package is built within one request. On DEV a 600-document (91 MB)
  ZIP took 146 s, so at that file size one package covers roughly 1,000 documents; a larger study is exported by
  scope (for example by zone or Final only). Measured on DEV for 240 documents: ZIP export 29 s, EMS export 16 s, load
  package 22 s, verify 100 files per call (repeated automatically), dry run 1 s, reconcile 1 s. Signed acceptance
  replies within seconds; full-text indexing of the new records continues in the background and a nightly job
  completes any that remain (200 per night).
- DEV runs on small compute; production is expected to be faster. Re-run on the client's pilot environment before
  quoting times in a contract.

## Live demonstration script (about 30 minutes)

Use a training study (`studies.is_training`) seeded the same way, never client data.

1. **Structure (KO-1), 5 min.** Open the study, then Navigator: zones → sections → artifacts follow RM 3.3.1 numbering.
   Open the eTMF plan and show expected documents per artifact and the completeness figure.
2. **Filing and QC, 5 min.** Upload a document through Document Intake, index it, submit for QC, reject with a coded
   reason, resubmit, accept with password re-entry (electronic signature). Show the signature manifestation.
3. **Audit trail, 3 min.** Open the document's history and the study audit trail; explain the hash chain
   (each entry carries the previous entry's hash; `verify_audit_chain` reports 0 broken links).
4. **Inspection Mode, 5 min.** Create an inspection session, open the inspector link in a private window with the
   access code, show read-only access limited to the scope, then the activity log of what the inspector viewed.
5. **Full export (KO-4), 5 min.** Reports & exports → ZIP of Final documents; time it on screen; open the ZIP and
   `metadata.xlsx`; recompute one file's SHA-256 and match it to the sheet. Then the signed transfer package with
   `manifest.json`, `audit-trail.xlsx` and `signatures.xlsx`.
6. **EMS round trip (KO-6), 7 min.** Export the EMS package; validate `exchange.xml` against the XSD (any validator);
   import it into a second study, run verify, dry run, reconcile and signed acceptance; compare one record's metadata
   side by side. Point to the field-by-field table above for the full set.
