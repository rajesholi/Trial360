# Part 33 — Product gaps from due diligence: EMS v1.0.2, medical device studies, check-out / check-in, PDF/A

Why: the remaining product gaps that sponsors ask about in due diligence (question bank DD-040, DD-048, DD-064,
DD-065, DD-102, DD-103; roadmap Q4 2026). Client-neutral: every device sponsor and every inspection-minded QA team
asks the same.

Status: 33a, 33b and 33c built and verified on DEV (2026-10-12); 33d needs an owner decision (converter service).

## 33a — eTMF-EMS v1.0.2 conformance (done 2026-10-12)
- **D147** EMS v1.0.2 is release 22.1 (2022-01-21), a minor release whose schema change lets `TMFRMVERSION` carry a
  three-part Reference Model version (`3.3.1`). Our schema copy contains it; exports write `TMFRMVERSION="3.3.1"` and
  are validated against the schema with xmllint (`tests/integration/tmf-exchange.test.ts`, 5/5). Recorded in
  `docs/standards/etmf-ems/README.md`, the standards statement, the trust page and DD-040 (Available).

## 33b — Medical device studies
Facts from the loaded Reference Model 3.3.1 (250 artifacts): every artifact carries drug and device applicability
flags (`sponsor_doc`, `investigator_doc`, `device_sponsor_doc`, `device_investigator_doc`), but nothing uses them yet.
Drug and device trials share every artifact except two device-only ones: 02.01.10 Report of Prior Investigations and
05.02.19 Investigators Agreement (Device). Device records sponsors name (IDE, CE certificate, device accountability,
explant) are filed under existing artifacts, so they become organisation document types (Part 26, RM-07).

- **D148 Study product type.** `studies.product_type`: `drug` (default), `biologic`, `device`, `combination`. Set on
  the study form; changing it needs a reason and is audited. Device and combination studies show the device-only
  artifacts; drug and biologic studies do not (artifact browser, gap analysis, expected-document lists).
- **D149 Plan items by product type.** `plan_template_items.applies_to`: `all` (default), `drug`, `device`.
  `generate_placeholders()` (the one function both plan application and milestone triggers use) skips an item that
  does not apply to the study's product type; `combination` takes both, `biologic` counts as drug. Existing items stay
  `all`, so nothing changes for current studies.
- **D150 Device document-type pack.** One administrator action (reason required, audited; names that already exist
  are skipped) installs these organisation document types, mapped from the artifact definitions:

  | Document type | Reference Model artifact | Basis in the definition |
  |---|---|---|
  | IDE Application | 03.01.01 Regulatory Submission | submission requesting approval to conduct the trial |
  | IDE Approval Letter (FDA) | 03.01.02 Regulatory Authority Decision | notification that the submission is approved |
  | IDE Number Notification | 03.01.03 Notification of Regulatory Identification Number | definition names "US Device = IDE Number" |
  | Competent Authority Notification (EU MDR) | 03.01.01 Regulatory Submission | notification to a regulatory agency |
  | Competent Authority Decision (EU MDR) | 03.01.02 Regulatory Authority Decision | authority decision on the submission |
  | CE Certificate / Declaration of Conformity | 06.02.03 IP Verification Statements | certificate required by regulation to verify quality |
  | Instructions for Use (IFU) | 06.01.02 IP Instructions for Handling | how the investigational product is handled |
  | Device Accountability Log | 06.01.05 IP Accountability Documentation | allocation to subjects and reconciliation |
  | Device Reconciliation Report | 06.01.05 IP Accountability Documentation | reconciliation before return |
  | Device Serial Number Allocation | 06.03.01 IP Treatment Allocation Documentation | definition names device serial numbers |
  | Device Maintenance / Calibration Log | 06.04.03 Maintenance Logs | definition names devices and calibration |
  | Explanted Device Return Record | 06.01.10 IP Return Documentation | **review**: returns to sponsor; safety findings go to zone 07 |

  It also adds two plan items with `applies_to = device`: 02.01.10 (study level) and 05.02.19 (site level), so device
  studies expect them. Each type's description says which artifact it files under and why.

## 33c — Check-out / check-in
- **D151** A user with `upload_document` can check out a **Draft** document (Final documents start a revision first, which
  makes a Draft). While checked out, only the holder can add a file version or change its metadata (database guard on
  `documents`); everyone else sees "Checked out by <name> since <time>" in the Navigator and the document panel.
  Check-in = the holder adds the new file version (the lock is released) or cancels the check-out. Administrators with
  `manage_roles` can release a lock with a reason. Check-out, check-in, cancel and release are audited; times are the
  server's. Columns `checked_out_by`, `checked_out_at`, `checkout_note` on `documents`; functions `checkout_document`,
  `checkin_document` (check-in or cancel), `release_checkout` (security definer with access and permission checks;
  lock messages name the holder). The lock and its holder show in the document panel of the Navigator.

## 33d — PDF/A renditions (owner decision needed)
True PDF/A needs a converter (fonts embedded, colour profile, XMP metadata, no transparency) and a validator
(veraPDF). Neither runs on Vercel functions or on this machine (no Java, Ghostscript or Docker). We will not claim
PDF/A for files that have not been converted and validated.

| Option | What | Cost / risk |
|---|---|---|
| **A (recommended)** | Self-hosted Gotenberg container (LibreOffice + PDF/A conversion) on a small US container host, called by the server; veraPDF validation in the test suite | about $5–25 / month; no new third party sees documents; also gives PDF renditions of Office files (today "unsupported") |
| B | A PDF conversion API (e.g. Adobe PDF Services) | per-document price; a new subprocessor that receives document content (DPA, PHI review) |
| C | Defer | answer "Planned" in due diligence |

With A: `document_renditions.kind = 'pdfa'` (original never changed), generated after filing and for archive packages;
the archive manifest lists the PDF/A rendition next to each original with both hashes.

**D152 (owner chose A, 2026-10-12).** Built and inactive until the converter is hosted:
- `lib/api/pdfa.ts`: PDF originals → `/forms/pdfengines/convert`, Office and images → `/forms/libreoffice/convert`, field
  `pdfa=PDF/A-2b`, basic auth (`GOTENBERG_URL`, `GOTENBERG_USERNAME`, `GOTENBERG_PASSWORD`). Optional per-file validation
  with a veraPDF REST service (`VERAPDF_URL`, profile `2b`); without it each rendition is recorded `not_validated` and the
  converter is qualified at each release by `scripts/pdfa-oq.mjs` (reference set: PDF, Word, Excel, PNG, JPEG, each
  validated by veraPDF; report `docs/validation/pdfa-oq-<date>.md`).
- `renditions.ts` step 3 makes the PDF/A rendition after filing and new file versions; a file that fails validation is
  not stored (status failed). `document_renditions.conformance` and `.validation` (migration `20261124000001`).
- Export, archive and transfer packages include `<title> (PDF-A).pdf` next to the original; the manifest gives
  `rendition_of`, `conformance`, `validation` and the SHA-256 of both files.
- Hosting (owner): one container `gotenberg/gotenberg:8`, US region, 1 GB RAM or more, basic auth on, HTTPS. The host
  becomes a subprocessor (document files pass through it during conversion; Gotenberg keeps no copies).

## Verification results (DEV, 2026-10-12)
- Integration: part33b 5/5, part33c 6/6; regression suites for placeholders, milestones, document types, story,
  reference study (52/52) and documents, QC, post-filing, certified copies, retention (85/85); EMS 5/5.
- Mutation checks: removing the product-type filter fails the plan test; removing the other-user block in the
  check-out guard fails the lock test.
- E2E: part33 9/9 (product type, device pack, plan refresh, check-out seen by others, cancel); navigator 17/17,
  post-filing 13/13, lifecycle 6/6.
- IQ on DEV: 241/241 (2 new Part 33 checks).

## Build order and verification
1. 33b migration (DEV first): product type, applies_to, generate_placeholders filter, device pack function; API and UI;
   tests (unit, integration with a device and a drug study, e2e); IQ checks.
2. 33c migration and guard; API and UI; tests incl. mutation check on the guard.
3. 33d after the owner chooses an option.
Release with owner go-ahead; release note impact **Low** (new optional functions; existing studies unchanged).

## Release (2026-10-12)
Migrations 20261123000001 and 20261123000002 applied to PROD; IQ on PROD 241/241; commit 6a52d65 pushed and deployed
by Vercel from the push. Production smoke: status ok, /platform and /trust 200 (trust page shows EMS v1.0.2), new
routes refuse unauthenticated calls (401), page health 7/7. Release recorded in system_releases (impact low).
33d (PDF/A) waits for the owner's choice of converter option.
