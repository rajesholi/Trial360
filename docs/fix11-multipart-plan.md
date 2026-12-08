# Fix 11 — Multi-part export packages (plan)

| | |
|---|---|
| Status | **Built on DEV 2026-11-11** (owner OK 2026-11-10: "complete the building"). Migration `20261219000002_fix11_export_parts.sql` on DEV only; PROD at release. See "As built" below |
| Problem | ZIP, archive and transfer packages are built whole in memory and stored as one object. Supabase Storage refuses objects above the project upload limit (default 50 MB). A 600-document study (~91 MB) failed (evidence run 2026-11-04). Interim fix live: exports stop early with a clear size message (`MAX_BYTES` in `lib/api/exporter.ts`) |
| Goal | Any study size exports, whatever the Storage limit, with the same integrity guarantees (SHA-256 per file, manifest, audit of every download) |
| Requirements | EXP-02, EXP-04, ARC-xx (archive), KO-4 (timed full export, Endogenix DD) |

## Why not only raise the limit
Raising the Storage limit to 1 GB (owner action, Pro plan) fixes studies up to ~1 GB. But it doesn't fix three things:
- **Memory:** the whole ZIP sits in one Vercel function's memory (2 GB default). The file buffers and the ZIP output are both held at once, so a ~900 MB package hits the ceiling.
- **Time:** `maxDuration = 300` s. A large study's download, hash and compress steps don't fit in one invocation.
- **Ceiling:** a 25-year archive of a large study can exceed any single-object limit.

So both are needed. The owner raises the limit now, which is quick and unblocks the DD demo. Multi-part is the durable fix.

## Decisions
| ID | Decision | Why |
|---|---|---|
| F11-D1 | A package is 1..N **parts**. Each part is a self-contained, valid ZIP no larger than `PART_BYTES` = min(500 MB, 0.9 × Storage limit) | A reviewer can open any part alone; it fits every limit with headroom |
| F11-D2 | Documents are never split across parts. A document and all its versions and renditions go in the same part; a single file larger than `PART_BYTES` fails with a clear message | Folder per artifact stays whole; no re-assembly tool needed |
| F11-D3 | Every part holds the same folder layout (`<study>/<zone>/<section>/<artifact>/…`) and its own `manifest-part-N.json`. The **last** part also holds the full `manifest.json` (all parts, each file with its part number), `metadata.xlsx`, and for archive or transfer packages `audit-trail.xlsx`, `signatures.xlsx` and `TRANSFER-RECORD.txt` | One place lists everything; each part can still be checked on its own |
| F11-D4 | New table `export_job_parts` (job_id, part_no, file_path, file_size, file_count, file_hash, created_at server-stamped). RLS follows `export_jobs`. Insert by service role only; no update or delete. `export_jobs.file_hash` becomes the SHA-256 of the full manifest, and `part_count` is added | Per-part hash for integrity and audit; jobs with one part look the same as today |
| F11-D5 | Parts are built **one per background invocation**: the job runs part 1, stores it, records the row, then schedules the next part (`after()` + an internal signed call to `/api/v1/exports/:id/continue`). A job that stops mid-way resumes from the last stored part | Each invocation stays within time and memory limits |
| F11-D6 | Packing is planned up front from the stored sizes (`documents` and `document_file_versions` sizes, plus renditions), first-fit in document order. Actual bytes are re-checked while building | Part boundaries are known before any download, so the UI can show "part 2 of 5" |
| F11-D7 | Download: `POST /api/v1/exports/:id/download` takes `{ part: n }` (default 1; old clients still work). Each part download is audited separately ("Export downloaded", part n, sha256) | Same audit rule as today |
| F11-D8 | EMS (TMF exchange, v1.0.2) packages stay **single-part**. If too large, they fail early with "Use a ZIP/transfer package, or ask the administrator to raise the storage limit" | The EMS standard defines one exchange package; splitting it would break conformance (KO#6) |
| F11-D9 | Use streaming ZIP output per part (`generateInternalStream`, or `fflate`'s streaming zip) and free each file buffer once added | Peak memory ≈ one part, not the whole study |

## Changes
1. **SQL (DEV first, then PROD):** `export_job_parts` table, RLS, append-only guard; `export_jobs.part_count int not null default 1`; IQ check rows for the new table and guard.
2. **`lib/api/exporter.ts`:** `planParts()` (pure, unit-tested), `buildPart()`, `runExportPart(job, n)`. Final-part extras go in the last part. `finishExport` handles one part. `MAX_BYTES` is replaced by `PART_BYTES` (single-file guard only). EMS keeps the old path.
3. **Route** `POST /api/v1/exports/:id/continue`: service-signed (HMAC with `CRON_SECRET`, like the cron routes); runs the next part.
4. **Download route:** `part` parameter; reads `export_job_parts`.
5. **UI** (`ReportsExports.tsx`, `ArchiveRetention.tsx`): progress "Building part 2 of 5", one download button per part, the full-manifest hash shown, and a "What happens next:" line saying large studies arrive as several ZIP files.
6. **Docs:** `docs/trust/exit-and-archiving.md` (multi-part layout, how to verify), question-bank rows for export size, the README inside each part.

## Tests
- Unit: `planParts` (boundaries, a document never split, an oversize single file, every file in exactly one part).
- Integration (DEV): a 3-part export with `PART_BYTES` forced small; every manifest hash matches the downloaded bytes; the full manifest lists every file once; per-part download audit rows; RLS (another org can't read parts); resume after a simulated stop.
- Evidence (DEV, `EVIDENCE=1`): rerun the 600-document study, time it, and record it for KO-4.
- E2E: download two parts from the Reports panel.

## Out of scope
- Splitting EMS packages (F11-D8).
- Resumable browser downloads (each part is a normal signed URL).

## As built (2026-11-11)
- **F11-D5 changed.** Parts are built one after another in **one** background run, each stored and freed before the
  next, so memory stays at about one part. Building each part in a separate invocation is deferred: packages are read
  *as the requesting user* (RLS and storage policies decide what goes in), and an internal follow-up call has no user
  session. Doing it with the service role would weaken that rule. The 300-second limit and `MAX_FILES` (2,000
  documents) still bound one run; the evidence run below measures the margin.
- **F11-D6 simplified.** Parts are packed greedily from the actual downloaded bytes (`startsNewPart`), not planned
  from stored sizes, so a part never exceeds the limit because of a wrong stored size. The UI shows "N parts stored
  so far" while running and one download button per part when done.
- **F11-D4 detail.** A one-part package keeps `export_jobs.file_hash` = the ZIP's SHA-256, exactly as before (existing
  verification steps keep working). A multi-part package's `file_hash` is the SHA-256 of its `manifest.json`; each
  part's SHA-256 is in `export_job_parts` and, for earlier parts, in `manifest.json`.
- `export_job_parts`: readable by whoever can read the job; written by the service role only; append-only except
  `removed_at` (set once, server time), which the nightly job sets when it deletes an expired part's file. A part row
  is deleted only together with its job (cascade).
- A job that fails part-way removes the parts it stored (rows stay, stamped removed).
- Every package now has `manifest.json` (ZIP exports had none before). Earlier parts carry `README.txt` and
  `manifest-part-<n>.json`; `metadata.xlsx` gains a Part column.
- Tests: `tests/unit/export-parts.test.ts`, `tests/integration/export-parts.test.ts` (3-part ZIP, multi-part
  transfer, hashes, audit per part, RLS, append-only, failure clean-up), evidence suite downloads every part.

## Owner actions
1. **Now:** Supabase dashboard (DEV and PROD) → Storage → Settings → upload limit 1 GB, then set the Vercel env var `STORAGE_UPLOAD_LIMIT_MB=1024` and redeploy. This works with today's code.
2. OK to build this plan, which includes one new table on DEV and PROD.
