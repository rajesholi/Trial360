// Part 67b (docs/part67-plan.md): page text of ISF files for Ask Trinity. ISF-only: reads isf_* tables and the
// isf-documents bucket, writes isf_text_pages and isf_text_status (service role; derived data, never a record).
// * Only for sites whose PI / ISF owner switched Ask Trinity on (isf_ai_settings.ask_trinity).
// * Never for a record the AI may not read (isf_ai_readable: participant consent, unblinding, restricted sections,
//   records not on the ISF Index): those get status "excluded" and no text is read from the file at all.
// * PDFs keep their pages; Word and text files are stored whole as page 1 (paged = false, no page is cited).
//   A PDF with no text layer (a scan) is read by OCR, which is an AI call, so it runs only because the site switched
//   Ask Trinity on.
// Rows are only upserted, never deleted: readers keep only pages whose file_hash is the record's current one.
import { ocrPdf } from "./ai";
import { serviceClient } from "./service";
import { extractText, pageRows } from "./textindex";

const BUCKET = "isf-documents";
const MAX_BYTES = 30 * 1024 * 1024;
const OCR_MAX_BYTES = 20 * 1024 * 1024;
const BATCH = 100;

type Version = { id: string; document_id: string; org_id: string; site_id: string; study_id: string; file_path: string; file_name: string; file_hash: string; mime_type: string | null };
export type IndexOutcome = "indexed" | "empty" | "failed" | "excluded" | "current" | "off";

const VERSION_FIELDS = "id, document_id, org_id, site_id, study_id, file_path, file_name, file_hash, mime_type";

/** Sites (of the given ones) whose Ask Trinity switch is on. */
async function sitesOn(siteIds: string[]): Promise<Set<string>> {
  if (!siteIds.length) return new Set();
  const { data } = await serviceClient().from("isf_ai_settings").select("site_id").in("site_id", siteIds).eq("ask_trinity", true);
  return new Set((data ?? []).map((r) => r.site_id as string));
}

async function aiReadable(documentId: string): Promise<boolean> {
  const { data, error } = await serviceClient().rpc("isf_ai_readable", { p_document_id: documentId });
  if (error) throw new Error(`Could not check whether the AI may read the record: ${error.message}`);
  return data === true;
}

async function setStatus(v: Version, status: Exclude<IndexOutcome, "current" | "off">, pages: number, error: string | null = null) {
  const { error: e } = await serviceClient().from("isf_text_status").upsert([{
    version_id: v.id, document_id: v.document_id, org_id: v.org_id, site_id: v.site_id, study_id: v.study_id, file_hash: v.file_hash,
    status, pages, error: error ? error.slice(0, 500) : null,
  }], { onConflict: "version_id" });
  if (e) throw new Error(`Could not record the text status: ${e.message}`);
}

/** The pages of one file, as stored: PDFs page by page (OCR for scans), other files whole as page 1. */
export async function fileTexts(bytes: Uint8Array, name: string, type: string | null, ocr: (pdf: Uint8Array) => Promise<string[]> = async (pdf) => (await ocrPdf(pdf)).pages):
  Promise<{ paged: boolean; pages: { page_no: number; content: string }[] } | null> {
  const t = await extractText(bytes, name, type);
  if (t.pageTexts) {
    if (t.status === "indexed") return { paged: true, pages: pageRows(t.pageTexts) };
    if (bytes.length > OCR_MAX_BYTES) return { paged: true, pages: [] };
    return { paged: true, pages: pageRows(await ocr(bytes)) };
  }
  if (t.status === "unsupported") return null;
  return { paged: false, pages: t.content ? [{ page_no: 1, content: t.content.slice(0, 200_000) }] : [] };
}

/** (Re)indexes one file version; a no-op when it was already indexed for the same file. Never throws. */
export async function indexVersion(v: Version, force = false): Promise<IndexOutcome> {
  const svc = serviceClient();
  try {
    if (!force) {
      const { data: s } = await svc.from("isf_text_status").select("file_hash, status").eq("version_id", v.id).maybeSingle();
      // "excluded" is checked again: a record moved out of a restricted section becomes readable.
      if (s && s.file_hash === v.file_hash && s.status !== "failed" && s.status !== "excluded") return "current";
    }
    if (!(await aiReadable(v.document_id))) { await setStatus(v, "excluded", 0); return "excluded"; }
    const { data: blob } = await svc.storage.from(BUCKET).download(v.file_path);
    if (!blob) { await setStatus(v, "failed", 0, "The file could not be read"); return "failed"; }
    if (blob.size > MAX_BYTES) { await setStatus(v, "failed", 0, "The file is larger than 30 MB"); return "failed"; }
    const texts = await fileTexts(new Uint8Array(await blob.arrayBuffer()), v.file_name, v.mime_type);
    if (!texts || !texts.pages.length) { await setStatus(v, "empty", 0, texts ? null : "This file type has no readable text"); return "empty"; }
    const rows = texts.pages.map((p) => ({ version_id: v.id, document_id: v.document_id, org_id: v.org_id, site_id: v.site_id, study_id: v.study_id,
      file_hash: v.file_hash, paged: texts.paged, ...p }));
    for (let i = 0; i < rows.length; i += BATCH) {
      const { error } = await svc.from("isf_text_pages").upsert(rows.slice(i, i + BATCH), { onConflict: "version_id,page_no" });
      if (error) throw new Error(`Page text write failed: ${error.message}`);
    }
    await setStatus(v, "indexed", rows.length);
    return "indexed";
  } catch (e) {
    await setStatus(v, "failed", 0, (e as Error).message).catch(() => undefined);
    return "failed";
  }
}

/** Indexes the current file of the given ISF records, for sites with Ask Trinity on. Never throws. */
export async function indexIsfRecords(documentIds: string[]): Promise<void> {
  if (!documentIds.length) return;
  try {
    const svc = serviceClient();
    const { data: docs } = await svc.from("isf_documents").select("id, site_id, version_no").in("id", documentIds);
    const on = await sitesOn([...new Set((docs ?? []).map((d) => d.site_id as string))]);
    for (const d of docs ?? []) {
      if (!on.has(d.site_id)) continue;
      const { data: v } = await svc.from("isf_document_versions").select(VERSION_FIELDS).eq("document_id", d.id).eq("version_no", d.version_no).maybeSingle();
      if (v) await indexVersion(v as Version);
    }
  } catch { /* the daily backfill catches up */ }
}

/** Backfill: current files of records at sites with Ask Trinity on that have no (or a failed) text status yet.
 *  `siteId` limits it to one site (used right after the switch is turned on). Returns how many were indexed. */
export async function backfillIsfText(limit = 100, siteId?: string): Promise<number> {
  const svc = serviceClient();
  let sites = svc.from("isf_ai_settings").select("site_id").eq("ask_trinity", true);
  if (siteId) sites = sites.eq("site_id", siteId);
  const { data: on } = await sites;
  const siteIds = (on ?? []).map((r) => r.site_id as string);
  if (!siteIds.length) return 0;
  const { data: docs } = await svc.from("isf_documents").select("id, version_no, file_hash").in("site_id", siteIds)
    .not("index_item_id", "is", null).is("archived_at", null).not("file_hash", "is", null).order("created_at", { ascending: false }).limit(5000);
  if (!docs?.length) return 0;
  const { data: done } = await svc.from("isf_text_status").select("document_id, file_hash, status").in("document_id", docs.map((d) => d.id));
  const settled = new Set((done ?? []).filter((s) => s.status !== "failed").map((s) => `${s.document_id}:${s.file_hash}`));
  const failed = new Set((done ?? []).filter((s) => s.status === "failed").map((s) => `${s.document_id}:${s.file_hash}`));
  const key = (d: { id: string; file_hash: string }) => `${d.id}:${d.file_hash}`;
  // New files first, earlier failures last (so files that keep failing never hold up the rest).
  const todo = [...docs.filter((d) => !settled.has(key(d)) && !failed.has(key(d))), ...docs.filter((d) => failed.has(key(d)))].slice(0, limit);
  let n = 0;
  for (const d of todo) {
    const { data: v } = await svc.from("isf_document_versions").select(VERSION_FIELDS).eq("document_id", d.id).eq("version_no", d.version_no).maybeSingle();
    if (v && (await indexVersion(v as Version, true)) === "indexed") n++;
  }
  return n;
}
