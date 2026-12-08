# Part 30 — Office files in the viewer, bulk certification of scanned batches

Requirements: VWR-01, CCP-07. Migration `20261120000001_part30_bulk_certify`.

## Decisions
- **D120 Office files shown in the viewer (VWR-01).** Word (.docx), Excel (.xlsx) and PowerPoint (.pptx) files open in
  the viewer as a preview built in the browser from the file itself: paragraphs, headings, emphasis, lists and tables
  for Word; every sheet as a table of values for Excel; the text of each slide for PowerPoint. The preview is built as
  page elements, never as raw HTML, and is labelled "Preview: the original file is the record"; download stays
  available (and logged) for the exact original. Nothing is converted or stored. Legacy binary formats (.doc, .xls,
  .ppt) and files too large to preview safely (over 25 MB unpacked, or over 20,000 rows) are offered for download as
  before. Images, charts and formulas are not drawn; the preview says so.
- **D121 Bulk certification (CCP-07).** Documents selected in the Navigator can be certified together as one scanned
  batch: one method (paper scan or electronic conversion), one description and location of the originals, the four
  verifications confirmed for the batch, and one password entry. Each document still gets its own signature
  ("Certified as a true copy of the original"), its own certified-copy record and its own audit entry, through the same
  rules as certifying one document (who may certify, file present, not already certified). The batch is all or
  nothing: if any document cannot be certified, none is, and the message names it. Up to 200 documents per batch;
  electronic duplicates (which need each source's hash) are certified one at a time.

## Verification
`tests/integration/part30.test.ts`, `tests/e2e/part30.mjs`, plus the existing suites.
