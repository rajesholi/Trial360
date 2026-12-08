# Fix 1 plan: AI record-type suggestions for every file that reaches Document Intake

Status: **approved by the owner 2026-10-26; built.** All three recommendations in §3 accepted.
Builds on Fix 6 (prompt `classify-v3`, the 20 % / 70 % rules).

## 1. The problem today
| Gap | What happens now |
|---|---|
| **A. Email and API files get no suggestion** | Files sent to a study's intake email address, or through the ingest API, land in Document Intake with no AI suggestion. Someone must open each one and click "Suggest record type". Only files uploaded in the browser get one automatically. |
| **B. Only PDFs get a suggestion** | Word, text, CSV and image files get no suggestion, though Document Intake accepts them. |

## 2. What changes

### 2.1 Every file is classified on arrival
- **Email and API:** after the file is stored, the server asks the AI in the background. The email or API call
  is not slowed down and never fails because of the AI.
- **Browser upload:** stays as today (it already asks right after upload).
- The organisation's AI switch still decides: when classification is off, nothing is sent.
- The result follows the Fix 6 rules exactly (fill at 70 %, suggest at 20 %, note below that or for "not a
  trial record").

### 2.2 Who "asked" for it
Today every AI result records the person who asked (`requested_by`). For email and API files nobody asked.
- `requested_by` may be empty; the record says instead **"automatically on receipt (email)"** or **"(API)"**,
  shown in the AI box. Nothing else about the record changes: model, version, evidence, file hash.
- The person's decision is still recorded the same way when they file or dismiss.

### 2.3 More file types
| File type | How the AI reads it | Evidence shown |
|---|---|---|
| PDF | As today | Page number + quote |
| PNG, JPEG | Turned into a one-page PDF first (the code already exists for renditions) | Page 1 + quote |
| Word (.docx), .txt, .csv | The text is taken out and sent as text (code already exists for search) | Quote only, no page number |
| Old Word (.doc), Excel, PowerPoint | Converted to PDF by the document converter, **only when it is set up** (`GOTENBERG_URL`) | Page number + quote |
| TIFF, or Office without the converter | No suggestion. The AI box says "AI suggestions aren't available for this file type yet." | — |

The original file is never changed; the conversion is only used to ask the AI.

### 2.4 How much is sent
- Same 20 MB limit per file as today.
- Email: up to 3 files classified at the same time; the rest wait their turn.

## 3. Decisions for the owner (recommendation first)
1. **Classify every file automatically, from all three routes?** Recommend **yes**. Cost: one AI call per file
   received, only while the switch is on.
2. **Leave `requested_by` empty and record "automatic on receipt (email / API)"?** Recommend **yes**. The
   alternative, a fake "system" user per organisation, would look like a real person in the audit trail.
3. **Word, text and image files are not covered by the accuracy study (DD-071 tests PDFs).** Recommend: show
   them anyway, add one line in the AI box "Accuracy is measured for PDFs; check other file types with extra
   care", and add them to the study as a separately reported variant.
4. **Not in this fix** (separate items if wanted):
   - splitting one PDF that holds several documents (the pre-QC check already flags it)
   - sorting Document Intake by AI result ("not a trial record" first)

## 4. What it touches
- `lib/api/ai.ts`: the model call can take a PDF or plain text; a classification can run without a signed-in
  user (server only), and records how it was triggered.
- `lib/api/inbound.ts` (email) and `app/api/v1/ingest/documents/route.ts` (API): start the background
  classification after the item is created.
- `app/platform/AiAssist.tsx`: shown for all supported types; "automatic on receipt" label; the "not available
  for this file type" line; the accuracy note for non-PDF files.
- **Database (SQL first, DEV then PROD):** `ai_recommendations.requested_by` may be empty, but only when the
  record says it was automatic. No new tables.
- Docs: `docs/trust/ai-description.md`, the accuracy protocol (non-PDF variant), this plan.

## 5. Tests
- **Unit:** file type → how it is read (PDF, image, text, converter, not available).
- **Integration (DEV, AI stubbed):** an email with 2 attachments gets 2 automatic results; an API file gets one;
  with the switch off, none; a Word file is sent as text with no page numbers; a TIFF gets "not available"; an
  AI failure never fails the email or the API call.
- **Real-AI check (DEV):** one Word file, one image and one text file.

## 6. Order of work
1. SQL on DEV (`requested_by` rule), check; owner runs it on PROD before the push.
2. Server: model input types, automatic classification, email + API hooks.
3. Page: AI box changes.
4. Tests, build, compliance check, commit, push after the owner's go.
