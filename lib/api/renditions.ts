// Part 23 — derived files (DI-04, D74). Each derived file is a separate object at <org>/<study>/derived/<source hash>.*
// with a document_renditions row naming the hash of the file it was made from. The original is never changed and
// stays the record. Written by the server only (service role); readable by whoever can see the document.
//  * pdf_rendition: PNG/JPEG images → PDF (pdf-lib). Office files: no converter on the platform → "unsupported".
//  * ocr_text: scans and images with no text layer → text via the AI service, only when the organisation's "ocr"
//    switch is on. The text also goes to document_text (status "ocr") so full-text search finds it.
//  * pdfa: PDF, Office and image files → PDF/A-2b through the self-hosted converter (Part 33d, lib/api/pdfa.ts), with
//    its validation result. Only when the converter is configured (GOTENBERG_URL).
import { createHash } from "node:crypto";
import { PDFDocument } from "pdf-lib";
import { AI_MODEL, PROMPT_VERSION, ocrPdf } from "./ai";
import { PDFA_LEVEL, convertToPdfA, pdfaConfigured, validatePdfA } from "./pdfa";
import { serviceClient } from "./service";
import { PAGE_INDEX, extractText, indexDocuments, storePages } from "./textindex";

const MAX_BYTES = 20 * 1024 * 1024;
const PAGE_MAX = { w: 595, h: 842 };   // A4 in points; larger images are scaled down to fit
const IMAGE = /\.(png|jpe?g)$/i;
const OFFICE = /\.(docx?|xlsx?|pptx?)$/i;

type Doc = { id: string; org_id: string; study_id: string; file_path: string | null; file_name: string | null; file_type: string | null; file_hash: string | null };
type Kind = "pdf_rendition" | "ocr_text" | "pdfa";
type Row = { kind: Kind; status: "done" | "unsupported" | "failed" | "skipped"; file_path?: string | null; file_hash?: string | null; file_size_bytes?: number | null; pages?: number | null; generator: string; detail?: string | null;
  conformance?: string | null; validation?: "passed" | "failed" | "not_validated" | null };

const sha256 = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const isPdf = (d: Doc) => /pdf/i.test(d.file_type ?? "") || /\.pdf$/i.test(d.file_name ?? "");

/** PNG or JPEG bytes → a one-page PDF with the image at its own aspect ratio. */
export async function imageToPdf(bytes: Uint8Array, name: string): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const img = /\.png$/i.test(name) ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
  const scale = Math.min(1, PAGE_MAX.w / img.width, PAGE_MAX.h / img.height);
  const w = img.width * scale, h = img.height * scale;
  pdf.addPage([w, h]).drawImage(img, { x: 0, y: 0, width: w, height: h });
  pdf.setTitle(`Rendition of ${name}`);
  pdf.setProducer("Trial360 TMF360 rendition");
  return pdf.save();
}

async function upload(path: string, bytes: Uint8Array, type: string) {
  const { error } = await serviceClient().storage.from("Documents").upload(path, bytes, { contentType: type, upsert: true });
  if (error) throw new Error(`Could not store the derived file: ${error.message}`);
}

async function save(d: Doc, r: Row) {
  const { error } = await serviceClient().from("document_renditions").upsert([{
    org_id: d.org_id, document_id: d.id, source_hash: d.file_hash, kind: r.kind, status: r.status, file_path: r.file_path ?? null,
    file_hash: r.file_hash ?? null, file_size_bytes: r.file_size_bytes ?? null, pages: r.pages ?? null, generator: r.generator,
    detail: r.detail?.slice(0, 2000) ?? null, conformance: r.conformance ?? null, validation: r.validation ?? null, created_at: new Date().toISOString(),
  }], { onConflict: "document_id,source_hash,kind" });
  if (error) throw new Error(`Could not record the derived file: ${error.message}`);
}

async function ocrEnabled(orgId: string): Promise<boolean> {
  // On unless the organisation switched it off (the database holds the default, as for every AI feature).
  const { data, error } = await serviceClient().rpc("ai_feature_enabled", { p_org: orgId, p_feature: "ocr" });
  if (error) throw new Error(`Could not read the OCR switch: ${error.message}`);
  return data === true;
}

/** Makes the derived files of a document's current file. Existing results for the same file are kept unless forced. */
export async function deriveDocument(d: Doc, force = false): Promise<Row[]> {
  if (!d.file_path || !d.file_hash || !d.file_name) return [];
  const svc = serviceClient();
  const { data: existing } = await svc.from("document_renditions").select("kind, status").eq("document_id", d.id).eq("source_hash", d.file_hash);
  const have = new Map((existing ?? []).map((r) => [r.kind as Kind, r.status as string]));
  const settled = (k: Kind) => !force && have.has(k) && have.get(k) !== "failed" && have.get(k) !== "skipped";
  const base = `${d.org_id}/${d.study_id}/derived/${d.file_hash}`;
  const out: Row[] = [];

  const needImage = IMAGE.test(d.file_name);
  const needOffice = OFFICE.test(d.file_name);
  if (!needImage && !needOffice && !isPdf(d)) return out;

  let bytes: Uint8Array | null = null;
  const original = async () => {
    if (bytes) return bytes;
    const { data: blob } = await svc.storage.from("Documents").download(d.file_path!);
    if (!blob) throw new Error("The original file could not be read");
    if (blob.size > MAX_BYTES) throw new Error("The file is larger than 20 MB");
    bytes = new Uint8Array(await blob.arrayBuffer());
    return bytes;
  };

  // 1. PDF rendition.
  let renditionPdf: Uint8Array | null = null;
  if ((needImage || needOffice) && !settled("pdf_rendition")) {
    let row: Row;
    if (needOffice) {
      row = { kind: "pdf_rendition", status: "unsupported", generator: "none", detail: "No document converter on the platform; the original file is the record" };
    } else {
      try {
        renditionPdf = await imageToPdf(await original(), d.file_name);
        const path = `${base}.pdf`;
        await upload(path, renditionPdf, "application/pdf");
        row = { kind: "pdf_rendition", status: "done", file_path: path, file_hash: sha256(renditionPdf), file_size_bytes: renditionPdf.length, pages: 1, generator: "pdf-lib image-to-pdf v1" };
      } catch (e) {
        row = { kind: "pdf_rendition", status: "failed", generator: "pdf-lib image-to-pdf v1", detail: (e as Error).message };
      }
    }
    await save(d, row);
    out.push(row);
  }

  // 2. OCR: images, and PDFs whose text layer is empty.
  if ((needImage || isPdf(d)) && !settled("ocr_text")) {
    let row: Row | null = null;
    try {
      let source: Uint8Array | null = null;
      if (isPdf(d)) {
        const { data: text } = await svc.from("document_text").select("status, file_hash").eq("document_id", d.id).maybeSingle();
        const known = text && text.file_hash === d.file_hash ? text.status : (await extractText(await original(), d.file_name, d.file_type)).status;
        if (known === "no_text") source = await original();
      } else {
        if (!renditionPdf) {
          const { data: r } = await svc.from("document_renditions").select("file_path").eq("document_id", d.id).eq("source_hash", d.file_hash).eq("kind", "pdf_rendition").eq("status", "done").maybeSingle();
          if (r?.file_path) { const { data: blob } = await svc.storage.from("Documents").download(r.file_path); if (blob) renditionPdf = new Uint8Array(await blob.arrayBuffer()); }
        }
        source = renditionPdf;
      }
      if (source) {
        if (!(await ocrEnabled(d.org_id))) {
          row = { kind: "ocr_text", status: "skipped", generator: "none", detail: "OCR for scans is switched off for the organisation (AI settings)" };
        } else {
          const { pages, model } = await ocrPdf(source);
          const text = pages.map((t, i) => `--- Page ${i + 1} ---\n${t}`).join("\n\n");
          const content = new TextEncoder().encode(text);
          const path = `${base}.ocr.txt`;
          await upload(path, content, "text/plain; charset=utf-8");
          row = { kind: "ocr_text", status: "done", file_path: path, file_hash: sha256(content), file_size_bytes: content.length, pages: pages.length, generator: `${model || AI_MODEL} ${PROMPT_VERSION.ocr}` };
          const plain = pages.join("\n").replace(/\s+/g, " ").trim().slice(0, 1_000_000);
          const pagesStored = await storePages(d, pages);   // Part 66: Trinity cites the page
          const { error } = await svc.from("document_text").upsert([{ document_id: d.id, org_id: d.org_id, file_hash: d.file_hash, status: "ocr", content: plain, pages: pages.length,
            page_index: pagesStored ? PAGE_INDEX : null, extracted_at: new Date().toISOString() }], { onConflict: "document_id" });
          if (error) throw new Error(`Could not index the OCR text: ${error.message}`);
        }
      }
    } catch (e) {
      row = { kind: "ocr_text", status: "failed", generator: `${AI_MODEL} ${PROMPT_VERSION.ocr}`, detail: (e as Error).message };
    }
    if (row) { await save(d, row); out.push(row); }
  }

  // 3. PDF/A-2b rendition for long-term archiving (Part 33d), when the converter is configured.
  if (pdfaConfigured() && !settled("pdfa")) {
    const generator = `Gotenberg (LibreOffice) ${PDFA_LEVEL}`;
    let row: Row;
    try {
      const pdfa = await convertToPdfA(await original(), d.file_name);
      const check = await validatePdfA(pdfa);
      if (check.validation === "failed") {
        row = { kind: "pdfa", status: "failed", generator, detail: check.detail };   // not stored: it is not PDF/A
      } else {
        const path = `${base}.pdfa.pdf`;
        await upload(path, pdfa, "application/pdf");
        row = { kind: "pdfa", status: "done", file_path: path, file_hash: sha256(pdfa), file_size_bytes: pdfa.length, generator,
          conformance: PDFA_LEVEL, validation: check.validation, detail: check.detail };
      }
    } catch (e) {
      row = { kind: "pdfa", status: "failed", generator, detail: (e as Error).message };
    }
    await save(d, row);
    out.push(row);
  }
  return out;
}

export const DERIVE_FIELDS = "id, org_id, study_id, file_path, file_name, file_type, file_hash";

/** After filing, new file versions and imports. Never throws (the nightly job catches up). */
export async function deriveDocuments(ids: string[]) {
  if (!ids.length) return;
  try {
    const { data } = await serviceClient().from("documents").select(DERIVE_FIELDS).in("id", ids);
    for (const d of (data ?? []) as Doc[]) await deriveDocument(d).catch(() => undefined);
  } catch { /* nightly backfill */ }
}

/** Nightly: recent documents with images, Office files or text-less PDFs that have no derived result for their file yet. */
export async function backfillRenditions(limit = 50) {
  const svc = serviceClient();
  const { data } = await svc.from("documents").select(`${DERIVE_FIELDS}, document_renditions(source_hash, kind, status)`)
    .is("deleted_at", null).not("file_path", "is", null).order("created_at", { ascending: false }).limit(2000);
  type R = Doc & { document_renditions: { source_hash: string; kind: string; status: string }[] };
  const todo = ((data ?? []) as unknown as R[]).filter((d) => {
    if (!d.file_name) return false;
    const mine = d.document_renditions.filter((r) => r.source_hash === d.file_hash);
    if (IMAGE.test(d.file_name) || OFFICE.test(d.file_name)) return !mine.some((r) => r.kind === "pdf_rendition" && r.status !== "failed");
    return false;   // PDFs: OCR is attempted at filing; text-less ones can be re-run from the document
  }).slice(0, limit);
  let done = 0;
  for (const d of todo) { await deriveDocument(d).catch(() => undefined); done++; }
  return done;
}

/** Everything that follows a new file in the TMF: text index (NAV-07), then derived files (DI-04). Never throws. */
export async function afterNewFiles(ids: string[]) {
  await indexDocuments(ids);
  await deriveDocuments(ids);
}
