// Part 36a (D174, D175; 21 CFR 11.50, 11.70): the signed copy of a Sign360 request. Each signature field is stamped with
// the signer's printed name, the meaning of the signature and the server time (UTC); a certificate of completion is
// appended with the source document's SHA-256, every signature with its hash, and the full event log.
// Pure functions: no storage or database access, so they are unit-tested directly.
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

export type SourceInfo = { pageCount: number; rotatedPages: number[] };

export type StampSigner = { id: string; name: string; email: string; meaning: string; signedAt: string; signatureHash: string };
export type StampField = { signerId: string; page: number; x: number; y: number; w: number; h: number };
export type StampEvent = { at: string; event: string; actor: string | null; detail: string | null };
export type StampRequest = {
  id: string; title: string; studyCode: string; sourceName: string; sourceHash: string;
  sender: string; createdAt: string; completedAt: string;
};

/** Pages a PDF has, and which of them are rotated (fields are not placed on rotated pages). Throws for encrypted or broken files. */
export async function inspectPdf(bytes: Uint8Array): Promise<SourceInfo> {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  const pages = pdf.getPages();
  return { pageCount: pages.length, rotatedPages: pages.flatMap((p, i) => (p.getRotation().angle % 360 !== 0 ? [i + 1] : [])) };
}

// The standard fonts only cover WinAnsi; anything else is replaced so stamping never fails on a name.
export const winAnsi = (s: string) => s.replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");

/** "2026-11-04 14:32:08 UTC" from an ISO timestamp. */
export const utc = (iso: string) => new Date(iso).toISOString().replace("T", " ").slice(0, 19) + " UTC";

function fit(text: string, font: PDFFont, size: number, width: number): string {
  let t = winAnsi(text);
  if (font.widthOfTextAtSize(t, size) <= width) return t;
  while (t.length > 1 && font.widthOfTextAtSize(t + "...", size) > width) t = t.slice(0, -1);
  return t + "...";
}

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = [];
  for (const para of winAnsi(text).split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) <= width) { line = next; continue; }
      if (line) out.push(line);
      // A single word longer than the line (e.g. a hash) is broken by characters.
      let w = word;
      while (font.widthOfTextAtSize(w, size) > width) {
        let cut = w.length;
        while (cut > 1 && font.widthOfTextAtSize(w.slice(0, cut), size) > width) cut--;
        out.push(w.slice(0, cut));
        w = w.slice(cut);
      }
      line = w;
    }
    out.push(line);
  }
  return out;
}

const GREEN = rgb(0.02, 0.46, 0.28);
const INK = rgb(0.06, 0.1, 0.18);
const MUTED = rgb(0.4, 0.44, 0.5);

function stampField(page: PDFPage, f: StampField, s: StampSigner, font: PDFFont, bold: PDFFont) {
  const { width: W, height: H } = page.getSize();
  const x = f.x * W, w = f.w * W, h = f.h * H;
  const y = H - (f.y + f.h) * H;
  page.drawRectangle({ x, y, width: w, height: h, color: rgb(0.965, 0.996, 0.976), borderColor: GREEN, borderWidth: 0.8, opacity: 0.92 });
  const pad = Math.min(4, w * 0.04);
  const inner = w - 2 * pad;
  // 11.50: the meaning is shown in full — it wraps, and the text shrinks (to 4.5 pt) until every line fits the box.
  const linesAt = (size: number): [string, PDFFont, ReturnType<typeof rgb>][] => [
    ["Electronically signed by", font, GREEN],
    [s.name, bold, INK],
    ...wrap(`Meaning: ${s.meaning}`, font, size, inner).map((l): [string, PDFFont, ReturnType<typeof rgb>] => [l, font, INK]),
    [utc(s.signedAt), font, INK],
    [`Sign360 sig ${s.signatureHash.slice(0, 16)}`, font, MUTED],
  ];
  let size = 9;
  let lines = linesAt(size);
  while (size > 4.5 && lines.length * size * 1.18 > h - pad) {
    size = Math.max(4.5, size - 0.25);
    lines = linesAt(size);
  }
  let ty = y + h - pad - size;
  for (const [text, f2, color] of lines) {
    if (ty < y + pad / 2) break;
    page.drawText(fit(text, f2, size, inner), { x: x + pad, y: ty, size, font: f2, color });
    ty -= size * 1.18;
  }
}

/** Stamps the signatures and appends the certificate of completion. Returns the signed copy's bytes. */
export async function buildSignedPdf(source: Uint8Array, req: StampRequest, signers: StampSigner[], fields: StampField[], events: StampEvent[]): Promise<Uint8Array> {
  const pdf = await PDFDocument.load(source, { updateMetadata: false });
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const pages = pdf.getPages();
  const byId = new Map(signers.map((s) => [s.id, s]));

  for (const f of fields) {
    const page = pages[f.page - 1];
    const s = byId.get(f.signerId);
    if (!page || !s) throw new Error(`Signature field on page ${f.page} has no page or signer`);
    if (page.getRotation().angle % 360 !== 0) throw new Error(`Page ${f.page} is rotated; signature fields cannot be placed on it`);
    stampField(page, f, s, font, bold);
  }

  // Certificate of completion (A4), continued on as many pages as the event log needs.
  const A4: [number, number] = [595.28, 841.89];
  const M = 50, width = A4[0] - 2 * M;
  let page = pdf.addPage(A4);
  let y = A4[1] - M;
  const ensure = (need: number) => { if (y - need < M) { page = pdf.addPage(A4); y = A4[1] - M; } };
  const text = (t: string, opts: { f?: PDFFont; size?: number; color?: ReturnType<typeof rgb>; indent?: number; gap?: number } = {}) => {
    const size = opts.size ?? 9.5, f = opts.f ?? font, indent = opts.indent ?? 0;
    for (const line of wrap(t, f, size, width - indent)) {
      ensure(size + 4);
      page.drawText(line, { x: M + indent, y: y - size, size, font: f, color: opts.color ?? INK });
      y -= size + 4;
    }
    y -= opts.gap ?? 0;
  };
  const rule = () => { ensure(12); y -= 4; page.drawLine({ start: { x: M, y }, end: { x: M + width, y }, thickness: 0.6, color: rgb(0.85, 0.87, 0.9) }); y -= 10; };

  text("Certificate of completion", { f: bold, size: 18, gap: 2 });
  text("Sign360 - Trial360 OS electronic signatures", { color: MUTED, gap: 10 });
  text(`Document: ${req.title}`, { f: bold, size: 11 });
  text(`Study: ${req.studyCode}`);
  text(`Request ID: ${req.id}`);
  text(`Source file: ${req.sourceName}`);
  text(`Source SHA-256: ${req.sourceHash}`);
  text(`Sent by ${req.sender} on ${utc(req.createdAt)}; completed on ${utc(req.completedAt)}.`, { gap: 4 });
  text("The pages before this certificate are the source file, unchanged except for the signature stamps. Every signature below was given with the signer's user ID and password under 21 CFR Part 11 controls; its hash binds the signer, the meaning and the time to the source SHA-256 above.", { color: MUTED, size: 8.5 });
  rule();

  text("Signatures", { f: bold, size: 12, gap: 2 });
  signers.forEach((s, i) => {
    ensure(70);
    text(`${i + 1}. ${s.name} <${s.email}>`, { f: bold });
    text(`Meaning: ${s.meaning}`, { indent: 14 });
    text(`Signed: ${utc(s.signedAt)} (server time)`, { indent: 14 });
    text(`Signature SHA-256: ${s.signatureHash}`, { indent: 14, size: 8.5, gap: 6 });
  });
  rule();

  text("Event log", { f: bold, size: 12, gap: 2 });
  for (const e of events) {
    text(`${utc(e.at)}  ${e.event.toUpperCase()}${e.actor ? `  ${e.actor}` : ""}`, { f: bold, size: 8.5 });
    if (e.detail) text(e.detail, { indent: 14, size: 8.5, color: MUTED });
  }
  rule();
  text("The SHA-256 of this signed copy is recorded in Trial360 with the request and on its Document Intake item; the event log is hash-chained and append-only.", { color: MUTED, size: 8.5 });

  pdf.setTitle(winAnsi(req.title));
  pdf.setProducer("Trial360 OS Sign360");
  pdf.setKeywords([`sign360:${req.id}`, `source-sha256:${req.sourceHash}`]);
  return pdf.save();
}
