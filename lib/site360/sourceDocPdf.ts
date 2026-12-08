// Part 68: printable source document worksheets (one per visit) from a visit plan version. Server only (pdf-lib).
// Each visit starts on a new page: study and visit header, participant code and visit date lines, every assessment
// with its fields drawn for writing by hand, "Not done" with a reason, "Recorded by" per assessment, ALCOA
// correction rules, the investigator review signature, and a footer naming the version. Drafts carry a watermark.
import { PDFDocument, StandardFonts, degrees, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { timingText, type Assessment, type Content, type Field, type Visit } from "./sourceDocs";

export type WorksheetMeta = {
  studyCode: string; protocol?: string | null; sponsor?: string | null; siteName: string; siteCode?: string | null; piName?: string | null;
  versionNo: number; status: "draft" | "approved" | "retired" | "discarded"; approvedAt?: string | null; approvedBy?: string | null;
  protocolLabel?: string | null; generatedAt: string;
};

const W = 612, H = 792, M = 42; // US Letter, 0.58" margins
const INK = rgb(0.12, 0.17, 0.30), SOFT = rgb(0.29, 0.33, 0.44), FAINT = rgb(0.45, 0.48, 0.58), LINE = rgb(0.75, 0.77, 0.82);
const BAND = rgb(0.97, 0.95, 0.93), ORANGE = rgb(0.79, 0.28, 0.04);

/** Standard PDF fonts only encode WinAnsi: map common typography to plain characters and drop the rest. */
export function pdfSafe(s: string | null | undefined): string {
  return (s ?? "")
    .replace(/[‘’‛]/g, "'").replace(/[“”‟]/g, '"').replace(/[–—−]/g, "-")
    .replace(/≤/g, "<=").replace(/≥/g, ">=").replace(/…/g, "...").replace(/ /g, " ").replace(/•/g, "-")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[^\x20-\x7E -ÿ]/g, "");
}

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const words = pdfSafe(text).split(" ").filter(Boolean);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (font.widthOfTextAtSize(next, size) <= width) { cur = next; continue; }
    if (cur) lines.push(cur);
    // A single word wider than the line is cut.
    let word = w;
    while (font.widthOfTextAtSize(word, size) > width && word.length > 1) {
      let n = word.length - 1;
      while (n > 1 && font.widthOfTextAtSize(word.slice(0, n), size) > width) n--;
      lines.push(word.slice(0, n)); word = word.slice(n);
    }
    cur = word;
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : [""];
}

const fmtDate = (iso: string | null | undefined) => {
  if (!iso) return "";
  const d = new Date(iso);
  return `${String(d.getUTCDate()).padStart(2, "0")}-${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()]}-${d.getUTCFullYear()}`;
};

class Writer {
  page!: PDFPage;
  y = 0;
  pages: { page: PDFPage; visit: Visit }[] = [];
  constructor(private doc: PDFDocument, private font: PDFFont, private bold: PDFFont, private meta: WorksheetMeta, private visit: Visit) {}

  newPage() {
    this.page = this.doc.addPage([W, H]);
    this.pages.push({ page: this.page, visit: this.visit });
    this.y = H - M;
    this.header();
  }
  /** Moves to a new page when fewer than `need` points are left above the footer. */
  ensure(need: number) { if (this.y - need < M + 46) this.newPage(); }
  text(t: string, x: number, size: number, opts: { bold?: boolean; color?: ReturnType<typeof rgb> } = {}) {
    this.page.drawText(pdfSafe(t), { x, y: this.y, size, font: opts.bold ? this.bold : this.font, color: opts.color ?? INK });
  }
  line(x1: number, x2: number, y = this.y) { this.page.drawLine({ start: { x: x1, y }, end: { x: x2, y }, thickness: 0.6, color: LINE }); }
  box(x: number, y: number, s = 8) { this.page.drawRectangle({ x, y, width: s, height: s, borderColor: SOFT, borderWidth: 0.7 }); }

  header() {
    const m = this.meta;
    this.page.drawRectangle({ x: M, y: this.y - 50, width: W - 2 * M, height: 50, color: BAND });
    this.y -= 15;
    this.text("SOURCE DOCUMENT", M + 10, 8, { bold: true, color: ORANGE });
    const right = `Site: ${m.siteName}${m.siteCode ? ` (${m.siteCode})` : ""}`;
    this.text(right, W - M - 10 - this.font.widthOfTextAtSize(pdfSafe(right), 8), 8, { color: SOFT });
    this.y -= 15;
    this.text(`${m.studyCode}${m.protocol ? `  ${m.protocol}` : ""}`.slice(0, 95), M + 10, 11, { bold: true });
    this.y -= 13;
    const sub = [`Visit ${this.visit.code}: ${this.visit.name}`, timingText(this.visit), m.piName ? `PI: ${m.piName}` : ""].filter(Boolean).join("   |   ");
    this.text(sub.slice(0, 120), M + 10, 9, { color: SOFT });
    this.y -= 26;
  }

  participantLines() {
    // Labels on one row, the writing lines and boxes on the row below.
    this.text("Participant code", M, 7.5, { color: FAINT });
    this.text("Visit date (DD-MMM-YYYY)", M + 160, 7.5, { color: FAINT });
    this.text("Visit done in window", M + 320, 7.5, { color: FAINT });
    const base = this.y - 16;
    this.line(M, M + 140, base - 1);
    this.line(M + 160, M + 300, base - 1);
    this.box(M + 320, base - 1); this.page.drawText("Yes", { x: M + 331, y: base, size: 8, font: this.font, color: SOFT });
    this.box(M + 356, base - 1); this.page.drawText("No, reason:", { x: M + 367, y: base, size: 8, font: this.font, color: SOFT });
    this.line(M + 412, W - M, base - 1);
    this.y -= 34;
  }

  field(f: Field, x: number, width: number) {
    const size = 8.5;
    const label = `${f.label}${f.required ? "" : " (optional)"}${f.crf_field ? `  [CRF: ${f.crf_field}]` : ""}`;
    const labelW = Math.min(210, width * 0.42);
    const lines = wrap(label, this.font, size, labelW);
    const inputX = x + labelW + 10;
    const inputW = x + width - inputX;
    const opts = f.type === "yes_no" ? ["Yes", "No"] : f.type === "choice" || f.type === "multi_choice" ? (f.options ?? []) : [];
    // Lay out option boxes to know the height first.
    const optRows: string[][] = [[]];
    if (opts.length) {
      let used = 0;
      for (const o of opts) {
        const w = 14 + this.font.widthOfTextAtSize(pdfSafe(o), size) + 12;
        if (used + w > inputW && optRows[optRows.length - 1].length) { optRows.push([]); used = 0; }
        optRows[optRows.length - 1].push(o); used += w;
      }
    }
    const inputH = f.type === "long_text" ? 40 : opts.length ? optRows.length * 13 : 14;
    const h = Math.max(lines.length * 10.5, inputH) + 6;
    this.ensure(h + 4);
    const top = this.y;
    lines.forEach((l, i) => { this.page.drawText(l, { x, y: top - 9 - i * 10.5, size, font: this.font, color: INK }); });
    if (f.help) {
      // help text sits under the label when it fits
      const hl = wrap(f.help, this.font, 6.5, labelW)[0];
      if (lines.length === 1) this.page.drawText(hl, { x, y: top - 19, size: 6.5, font: this.font, color: FAINT });
    }
    if (opts.length) {
      optRows.forEach((row, r) => {
        let ox = inputX;
        for (const o of row) {
          this.box(ox, top - 10 - r * 13);
          this.page.drawText(pdfSafe(o), { x: ox + 11, y: top - 9 - r * 13, size, font: this.font, color: SOFT });
          ox += 14 + this.font.widthOfTextAtSize(pdfSafe(o), size) + 12;
        }
      });
      if (f.type === "multi_choice") this.page.drawText("(tick all that apply)", { x: x + width - 70, y: top - 9 - (optRows.length - 1) * 13, size: 6.5, font: this.font, color: FAINT });
    } else if (f.type === "checkbox") {
      this.box(inputX, top - 10);
    } else if (f.type === "long_text") {
      this.page.drawRectangle({ x: inputX, y: top - 40, width: inputW, height: 36, borderColor: LINE, borderWidth: 0.6 });
    } else {
      const hint = f.type === "date" ? "DD-MMM-YYYY" : f.type === "time" ? "HH:MM (24 h)" : "";
      const unit = pdfSafe(f.unit ?? "");
      const unitW = unit ? this.font.widthOfTextAtSize(unit, size) + 6 : 0;
      const lineEnd = f.type === "initials" ? inputX + 60 : f.type === "number" || f.type === "date" || f.type === "time" ? inputX + Math.min(140, inputW - unitW) : inputX + inputW - unitW;
      this.line(inputX, lineEnd, top - 11);
      if (unit) this.page.drawText(unit, { x: lineEnd + 4, y: top - 9, size, font: this.font, color: SOFT });
      if (hint) this.page.drawText(hint, { x: inputX, y: top - 19, size: 6, font: this.font, color: FAINT });
    }
    this.y = top - h;
  }

  assessment(a: Assessment) {
    this.ensure(70);
    // Title bar
    this.page.drawRectangle({ x: M, y: this.y - 16, width: W - 2 * M, height: 16, color: rgb(0.93, 0.94, 0.96) });
    this.y -= 11.5;
    this.text(a.name, M + 6, 9.5, { bold: true });
    if (a.protocol_ref) {
      const ref = `Protocol: ${a.protocol_ref}`.slice(0, 60);
      this.text(ref, W - M - 6 - this.font.widthOfTextAtSize(pdfSafe(ref), 7.5), 7.5, { color: SOFT });
    }
    this.y -= 12;
    // Not done
    const nx = M + 6;
    this.box(nx, this.y - 1); this.text("Not done, reason:", nx + 11, 8, { color: SOFT });
    this.line(nx + 85, W - M - 6, this.y - 2);
    this.y -= 15;
    if (a.instructions) {
      for (const l of wrap(a.instructions, this.font, 7.5, W - 2 * M - 12)) { this.ensure(12); this.text(l, M + 6, 7.5, { color: FAINT }); this.y -= 10; }
      this.y -= 2;
    }
    for (const f of a.fields) this.field(f, M + 6, W - 2 * M - 12);
    this.ensure(22);
    this.y -= 6;
    this.text("Recorded by (initials)", M + 6, 7.5, { color: FAINT }); this.line(M + 92, M + 150, this.y - 2);
    this.text("Date", M + 165, 7.5, { color: FAINT }); this.line(M + 186, M + 270, this.y - 2);
    this.y -= 16;
  }

  closing() {
    this.ensure(92);
    this.y -= 4;
    this.page.drawRectangle({ x: M, y: this.y - 34, width: W - 2 * M, height: 34, borderColor: LINE, borderWidth: 0.6 });
    this.y -= 12;
    this.text("Good documentation practice", M + 8, 7.5, { bold: true, color: SOFT });
    this.y -= 10;
    this.text("Write in ink at the time of the visit. Correct by a single line through the entry, then initial, date and give a reason.", M + 8, 7, { color: SOFT });
    this.y -= 9;
    this.text("No correction fluid, no overwriting, no blank fields: write N/A or Not done with a reason.", M + 8, 7, { color: SOFT });
    this.y -= 26;
    this.text("Investigator review", M, 8.5, { bold: true });
    this.y -= 18;
    this.text("Signature", M, 7.5, { color: FAINT }); this.line(M + 40, M + 250, this.y - 2);
    this.text("Printed name", M + 262, 7.5, { color: FAINT }); this.line(M + 315, M + 440, this.y - 2);
    this.text("Date", M + 450, 7.5, { color: FAINT }); this.line(M + 470, W - M, this.y - 2);
    this.y -= 14;
  }
}

/** Builds one PDF with a worksheet for each visit given (in plan order). */
export async function buildWorksheets(content: Content, meta: WorksheetMeta, visitKeys?: string[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const draft = meta.status !== "approved";
  doc.setTitle(pdfSafe(`Source documents ${meta.studyCode} v${meta.versionNo}${draft ? " DRAFT" : ""}`));
  doc.setSubject(pdfSafe(`${meta.siteName}; version ${meta.versionNo} (${meta.status})`));
  doc.setProducer("Trial360 OS Site360");
  doc.setCreator("Trial360 OS Site360 source document builder");

  const byKey = new Map(content.assessments.map((a) => [a.key, a]));
  const visits = content.visits.filter((v) => !visitKeys || visitKeys.includes(v.key));
  const all: { page: PDFPage; visit: Visit }[] = [];
  for (const v of visits) {
    const w = new Writer(doc, font, bold, meta, v);
    w.newPage();
    w.participantLines();
    if (v.notes) for (const l of wrap(`Visit notes: ${v.notes}`, font, 8, W - 2 * M)) { w.ensure(12); w.text(l, M, 8, { color: SOFT }); w.y -= 11; }
    for (const k of v.assessments) { const a = byKey.get(k); if (a) w.assessment(a); }
    w.closing();
    all.push(...w.pages);
  }
  if (!all.length) doc.addPage([W, H]);

  // Footers (page x of y counts within each visit) and the draft watermark.
  const status = meta.status === "approved"
    ? `Version ${meta.versionNo}, approved ${fmtDate(meta.approvedAt)}${meta.approvedBy ? ` by ${meta.approvedBy}` : ""}`
    : `Version ${meta.versionNo}, ${meta.status.toUpperCase()}: not for use with participants`;
  const counts = new Map<string, number>();
  for (const p of all) counts.set(p.visit.key, (counts.get(p.visit.key) ?? 0) + 1);
  const seen = new Map<string, number>();
  for (const { page, visit } of all) {
    const n = (seen.get(visit.key) ?? 0) + 1; seen.set(visit.key, n);
    page.drawLine({ start: { x: M, y: M + 14 }, end: { x: W - M, y: M + 14 }, thickness: 0.5, color: LINE });
    const left = pdfSafe(`${meta.studyCode} | ${visit.code} ${visit.name} | ${status}${meta.protocolLabel ? ` | Protocol ${meta.protocolLabel}` : ""}`).slice(0, 140);
    page.drawText(left, { x: M, y: M + 4, size: 6.5, font, color: FAINT });
    const right = `Page ${n} of ${counts.get(visit.key)}`;
    page.drawText(right, { x: W - M - font.widthOfTextAtSize(right, 6.5), y: M + 4, size: 6.5, font, color: FAINT });
    page.drawText(pdfSafe(`Generated ${fmtDate(meta.generatedAt)} by Trial360 OS Site360`), { x: M, y: M - 6, size: 6, font, color: FAINT });
    if (draft) {
      page.drawText("DRAFT - NOT FOR USE", { x: 120, y: 300, size: 52, font: bold, color: rgb(0.85, 0.3, 0.1), opacity: 0.12, rotate: degrees(35) });
    }
  }
  return doc.save();
}
