// Part 14a — text index for full-text search (NAV-07, D49). Extracts the text of a document's current
// file on the server and stores it in document_text (service role; the table is readable only
// together with its document). PDFs via pdf.js, Word .docx via its XML, plain text as is. Scans with no
// text layer are recorded as "no_text" (no OCR).
import JSZip from "jszip";
import { pdfPagesText } from "./pdftext";
import { serviceClient } from "./service";

const MAX_BYTES = 30 * 1024 * 1024;
const MAX_CHARS = 1_000_000;

type Doc = { id: string; org_id: string; file_path: string | null; file_name: string | null; file_type: string | null; file_hash: string | null };

/** `pageTexts` (PDFs only): the text of each page, page 1 first (Part 66). */
export async function extractText(bytes: Uint8Array, name: string, type: string | null): Promise<{ status: "indexed" | "no_text" | "unsupported"; content: string; pages: number | null; pageTexts?: string[] }> {
  const lower = name.toLowerCase();
  if (/pdf/i.test(type ?? "") || lower.endsWith(".pdf")) {
    const pages = await pdfPagesText(bytes);
    const content = pages.join("\n").replace(/\s+/g, " ").trim();
    return { status: content.length >= 3 ? "indexed" : "no_text", content: content.slice(0, MAX_CHARS), pages: pages.length, pageTexts: pages };
  }
  if (lower.endsWith(".docx")) {
    const zip = await JSZip.loadAsync(bytes);
    const xml = await zip.file("word/document.xml")?.async("string");
    if (!xml) return { status: "no_text", content: "", pages: null };
    const content = xml.replace(/<\/w:p>/g, "\n").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/\s+/g, " ").trim();
    return { status: content.length >= 3 ? "indexed" : "no_text", content: content.slice(0, MAX_CHARS), pages: null };
  }
  if (/^text\//i.test(type ?? "") || /\.(txt|csv|md)$/.test(lower)) {
    const content = new TextDecoder().decode(bytes).replace(/\s+/g, " ").trim();
    return { status: content ? "indexed" : "no_text", content: content.slice(0, MAX_CHARS), pages: null };
  }
  return { status: "unsupported", content: "", pages: null };
}

/** (Re)indexes one document's current file; a no-op when the stored text is for the same file hash. */
export async function indexDocument(doc: Doc, force = false): Promise<string> {
  const svc = serviceClient();
  if (!doc.file_path) return "no_file";
  if (!force) {
    const { data: existing } = await svc.from("document_text").select("file_hash, status").eq("document_id", doc.id).maybeSingle();
    if (existing && existing.file_hash === doc.file_hash && existing.status !== "failed") return "current";
  }
  let row: { status: string; content: string; pages: number | null; pageTexts?: string[] };
  try {
    const { data: blob } = await svc.storage.from("Documents").download(doc.file_path);
    if (!blob) row = { status: "failed", content: "", pages: null };
    else if (blob.size > MAX_BYTES) row = { status: "unsupported", content: "", pages: null };
    else row = await extractText(new Uint8Array(await blob.arrayBuffer()), doc.file_name ?? doc.file_path, doc.file_type);
  } catch {
    row = { status: "failed", content: "", pages: null };
  }
  const { pageTexts, ...text } = row;
  // Pages first: page_index says "pages stored" only once they are (a failed page write is retried by the backfill).
  const pagesStored = row.status === "failed" ? false : !pageTexts || await storePages(doc, pageTexts);
  const { error } = await svc.from("document_text").upsert([{ document_id: doc.id, org_id: doc.org_id, file_hash: doc.file_hash, ...text,
    page_index: pagesStored ? PAGE_INDEX : null, extracted_at: new Date().toISOString() }], { onConflict: "document_id" });
  if (error) throw new Error(`Text index write failed: ${error.message}`);
  return row.status;
}

// ---------------------------------------------------------------------------------------------
// Part 66: the text of each page, so Trinity can cite the exact page. Derived data: re-made from the file at any time.
// Rows are only ever upserted (never deleted): readers keep only pages whose file_hash is the document's current one.
// ---------------------------------------------------------------------------------------------
export const PAGE_INDEX = "v1";
const PAGE_CHARS = 200_000;
const PAGE_BATCH = 100;

/** The page texts worth storing: whitespace tidied, empty pages left out (page numbers keep their place). */
export function pageRows(pages: string[]): { page_no: number; content: string }[] {
  return pages.map((t, i) => ({ page_no: i + 1, content: (t ?? "").replace(/\s+/g, " ").trim().slice(0, PAGE_CHARS) })).filter((p) => p.content.length > 0);
}

/** Stores the pages of a document's current file. Returns false when a write failed (never throws). */
export async function storePages(doc: { id: string; org_id: string; file_hash: string | null }, pages: string[]): Promise<boolean> {
  try {
    const rows = pageRows(pages).map((p) => ({ document_id: doc.id, org_id: doc.org_id, file_hash: doc.file_hash, ...p, extracted_at: new Date().toISOString() }));
    for (let i = 0; i < rows.length; i += PAGE_BATCH) {
      const { error } = await serviceClient().from("document_text_pages").upsert(rows.slice(i, i + PAGE_BATCH), { onConflict: "document_id,page_no" });
      if (error) return false;
    }
    return true;
  } catch {
    return false;
  }
}

/** The pages of a stored OCR text file ("--- Page N ---" before each page, as Part 23 writes it). */
export function parseOcrPages(text: string): string[] {
  const out: string[] = [];
  const parts = text.split(/^--- Page (\d+) ---$/m);
  for (let i = 1; i + 1 < parts.length; i += 2) {
    const n = Number(parts[i]);
    if (n >= 1 && n <= 5000) out[n - 1] = parts[i + 1];
  }
  return Array.from(out, (t) => t ?? "");
}

/** Pages for a document read by OCR before Part 66: taken from its stored OCR text file, no new AI call. */
async function indexOcrPages(doc: Doc): Promise<boolean> {
  const svc = serviceClient();
  const { data: r } = await svc.from("document_renditions").select("file_path").eq("document_id", doc.id).eq("source_hash", doc.file_hash ?? "")
    .eq("kind", "ocr_text").eq("status", "done").maybeSingle();
  if (!r?.file_path) return false;
  const { data: blob } = await svc.storage.from("Documents").download(r.file_path);
  if (!blob) return false;
  const ok = await storePages(doc, parseOcrPages(await blob.text()));
  if (ok) await svc.from("document_text").update({ page_index: PAGE_INDEX }).eq("document_id", doc.id).eq("file_hash", doc.file_hash ?? "");
  return ok;
}

export const DOC_FIELDS = "id, org_id, file_path, file_name, file_type, file_hash";

/** Indexes the given documents by id (used after filing, new files and imports). Never throws. */
export async function indexDocuments(ids: string[]) {
  if (!ids.length) return;
  try {
    const { data } = await serviceClient().from("documents").select(DOC_FIELDS).in("id", ids);
    for (const d of (data ?? []) as Doc[]) await indexDocument(d).catch(() => undefined);
  } catch { /* the nightly backfill catches up */ }
}

/** Backfill for the daily job: documents with a file but no (or stale) text, then text without pages (Part 66),
 *  then earlier failures last (so files that keep failing never hold up the rest). */
export async function backfillTextIndex(limit = 200) {
  const svc = serviceClient();
  const { data } = await svc.from("documents").select(`${DOC_FIELDS}, document_text(file_hash, status, page_index)`)
    .is("deleted_at", null).not("file_path", "is", null).order("created_at", { ascending: false }).limit(5000);
  type Row = Doc & { document_text: { file_hash: string | null; status: string; page_index: string | null } | null };
  const rows = (data ?? []) as unknown as Row[];
  const stale = rows.filter((d) => !d.document_text || d.document_text.file_hash !== d.file_hash);
  const current = rows.filter((d) => d.document_text && d.document_text.file_hash === d.file_hash);
  const noPages = current.filter((d) => d.document_text!.page_index == null && ["indexed", "ocr"].includes(d.document_text!.status));
  const failed = current.filter((d) => d.document_text!.status === "failed");
  let done = 0;
  for (const d of [...stale, ...noPages, ...failed].slice(0, limit)) {
    if (d.document_text?.status === "ocr" && d.document_text.file_hash === d.file_hash) await indexOcrPages(d).catch(() => false);
    else await indexDocument(d, true).catch(() => undefined);
    done++;
  }
  return done;
}
