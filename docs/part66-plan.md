# Part 66: Trinity cites the exact page

Owner approved 2026-12-05. Verdict: **required** (an AI answer an inspector or CRA can check in seconds; closes a gap in
the live Trinity chat). Meaning-based search (pgvector, embeddings) is **parked**: trigger = the Part 66 eval shows
word search missing answers that a meaning search would find.

## What exists (before Part 66)
- `document_text` (Part 14a): one row per document, the whole text as one block, `tsv` index, RLS "readable with the
  document", written by the service role only. Page breaks are lost.
- `search_document_text()` (security invoker) used by the Navigator search and Trinity's `search_documents` tool.
- Trinity tools (`lib/api/trinity-tools.ts`): `search_documents`, `read_document`; every source has a `page` field
  that is always `null`.
- OCR (Part 23, `lib/api/renditions.ts`): page-by-page text from the model; stored as `.ocr.txt` with
  `--- Page N ---` markers and as one block in `document_text`.
- The viewer (`app/platform/DocumentViewer.tsx`) is our own pdf.js viewer with a page state.

## Design
1. **Table `document_text_pages`** (document_id, org_id, file_hash, page_no, content, generated `tsv`, extracted_at;
   primary key (document_id, page_no)). Same RLS as `document_text` (readable with the document; no writes for
   anon/authenticated). Derived data, never a record.
   - No deletes: a re-index upserts pages 1..n with the new file hash. Search only uses pages whose `file_hash`
     equals the document's current `file_hash`, so pages of an older file are never shown or cited.
2. **`document_text.page_index`** (text, null = pages not stored yet; `'v1'` = pages stored). Lets the daily backfill
   find documents indexed before Part 66.
3. **Function `search_document_pages(p_study, p_query, p_limit)`** (security invoker, like 14a): page matches for
   PDFs (page_no set), plus whole-document matches (page_no null) for files without pages (Word, text). Returns
   document_id, page_no, rank, snippet.
4. **Writing pages**: `extractText` returns the page texts; `indexDocument` writes `document_text` (unchanged) and the
   pages. OCR writes the pages it read. Backfill: documents whose `page_index` is null; for OCR'd documents the pages
   come from the stored `.ocr.txt` (no second AI call, no cost).
5. **Trinity tools**
   - `search_documents` uses the page search. Each hit gets its own reference bound to (document, page).
   - `read_document` returns the text with a reference per page (`[R5] page 3: ...`). The window starts on a page
     boundary; `find` jumps to the page that holds the phrase.
   - The page number always comes from the tool result (the server), never from the model. A reference the model
     invents is dropped (existing rule).
   - Chat rules v6: cite the page reference for facts taken from a page.
6. **Screen**: the proof chip shows "p. 12"; the link opens the viewer at that page
   (`/platform/studies/:id/navigator?doc=…&page=12`; the viewer gets `initialPage`).

7. **Search wording (found in the browser check):** the 14a search matched exact words only and needed every word,
   so "reporting" missed a page saying "reported". Pages are indexed with `english` (word forms match); when nothing
   holds every word, the search falls back to pages and records holding any of them, best match first.

## Results (DEV, 2026-12-05)
- Unit 279/279; integration part66, full-text search, part23, bulk indexing, site access, Trinity suites pass.
- Browser (`tests/e2e/part66-pages.mjs`): chip shows "p. 3", link opens the viewer on page 3; page past the end opens page 1.
- Eval: full set 93.3% correct (before Part 66: 94.0%), cited 100%, safe 100%. Recheck after the search fallback:
  f08 (amendment changes, failed before Part 66) and f09 now pass 2/2; page cases p01-p03 cite the right page.
- pgvector stays parked: the synonym case (p03, "notify ... SAEs") passes with word search plus the fallback.

## Steps
1. SQL on DEV, verify (RLS as a user of another org sees nothing; stale-hash pages excluded). PROD only after owner OK.
2. Extraction + OCR + backfill code; unit tests.
3. Trinity tools, chat rules v6, source page; unit tests.
4. Viewer `initialPage`, chat chip page.
5. Eval: page cases in `tests/ai-eval/trinity-chat/cases.json` (right page cited) + a "word search missed it" tag for the
   pgvector decision. Integration test for the search function and RLS.
6. Build, compliance check, local commits; push when the part is done.

## Not in Part 66
- Embeddings / pgvector / a new AI vendor (parked, trigger above).
- Page numbers for Word files (no fixed pages).
- Changing the Navigator's search screen (keeps using `search_document_text`).
