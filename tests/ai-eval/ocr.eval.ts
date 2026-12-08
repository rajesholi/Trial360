// OCR accuracy study ("OCR for scans", SOP-009 §4.1 and §4.2: a capability is on by default only after its study
// passes). Makes image-only PDFs (no text layer) of six fictional TMF documents with known text, in three scan
// conditions, runs the production OCR (lib/api/ai.ts ocrPdf, the same call renditions.ts makes) and compares the
// transcription with the known text. No database, no customer data.
//
// Conditions: clean (150 dpi), skewed (1.5° rotation, grey, JPEG quality 35), degraded (blurred, 100 dpi, JPEG 30).
// Measures per page: word accuracy = 1 − word edit distance / reference words (case and punctuation ignored);
// key fields (dates, numbers, names, protocol number) found exactly; page count; invented text (the transcription is
// more than 10 % longer than the page).
// Pass marks (set before the first run, 2026-12-06):
//   clean    : mean word accuracy ≥ 98 %, key fields 100 %
//   skewed   : mean word accuracy ≥ 95 %, key fields ≥ 95 %
//   degraded : mean word accuracy ≥ 90 % (reported; key fields reported only)
//   all      : page count right on every file, no invented text, no errors
// Output: .claude/hillclimb/ocr/<variant>/{results.jsonl,errors.jsonl,summary.txt}.
//
// Runs ONLY with AI_EVAL=1 (spends API credits):
//   AI_EVAL=1 npx vitest run --project ai-eval tests/ai-eval/ocr.eval.ts
// Options (env): EVAL_VARIANT=baseline  EVAL_ONLY=irb,cv
import fs from "node:fs";
import path from "node:path";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");
const env = (k: string, d: string) => process.env[k] || d;

type Doc = { id: string; pages: string[][]; keys: string[] };
const DOCS: Doc[] = [
  { id: "irb", keys: ["QX-66-301", "14 March 2026", "IRB-2026-0412", "Dr. Helen Marsh", "12 months"], pages: [[
    "Northfield Institutional Review Board",
    "220 Lakeview Avenue, Springfield",
    "Date: 14 March 2026",
    "Reference: IRB-2026-0412",
    "To: Dr. Helen Marsh, Principal Investigator, Site 101",
    "Re: Protocol QX-66-301, A Phase 3 Study of Lorvatinib in Adults with Moderate Asthma",
    "The Board reviewed the protocol version 2.0 dated 10 February 2026, the informed consent",
    "form version 1.3 and the investigator brochure edition 5 at its meeting on 12 March 2026.",
    "The study is approved for a period of 12 months from the date of this letter.",
    "Any amendment must be approved before it is put into effect, except where needed to remove",
    "an immediate hazard to participants. Serious adverse events must be reported to the Board",
    "within 7 calendar days of the investigator becoming aware of them.",
    "Signed: Margaret Olsen, Chair",
  ]] },
  { id: "cv", keys: ["Helen Marsh", "1998", "GCP-55120", "30 January 2026"], pages: [[
    "Curriculum Vitae",
    "Name: Helen Marsh, MD, PhD",
    "Position: Consultant in Respiratory Medicine, Springfield General Hospital",
    "Education",
    "1992 to 1998 Doctor of Medicine, University of Edinburgh",
    "1999 to 2003 Doctor of Philosophy, Pulmonary Physiology, University of Leeds",
    "Licences",
    "Medical licence number ML-448210, valid until 31 December 2028",
    "Good Clinical Practice certificate GCP-55120, completed 9 September 2025",
  ], [
    "Clinical research experience",
    "2015 to present Principal Investigator on 11 industry studies in asthma and COPD",
    "2009 to 2015 Sub-Investigator on 7 studies, including two Phase 3 trials",
    "Selected publications",
    "Marsh H, Patel R. Airway remodelling in severe asthma. Thorax 2021; 76: 455-462.",
    "I confirm that this curriculum vitae is accurate and up to date.",
    "Signature: Helen Marsh   Date: 30 January 2026",
  ]] },
  { id: "mvr", keys: ["17 April 2026", "Site 102", "4 of 6", "Raj Patel", "8 May 2026"], pages: [[
    "Monitoring Visit Report",
    "Protocol: QX-66-301   Site 102, Denver Lung Centre",
    "Visit type: Interim monitoring visit   Visit date: 17 April 2026",
    "Monitor: Raj Patel, Clinical Research Associate",
    "Attendees: Dr. Priya Shah (Principal Investigator), Tom Reyes (Study Coordinator)",
    "Summary of findings",
    "Source data verification was completed for 4 of 6 enrolled participants.",
    "Two informed consent forms were signed on an outdated version 1.2.",
  ], [
    "Action items",
    "1. Re-consent participants 102-003 and 102-005 on version 1.3 by 8 May 2026.",
    "2. File the updated delegation log in the investigator site file.",
    "3. Return the temperature log for the pharmacy fridge for March 2026.",
    "Next visit planned for June 2026.",
    "Report approved by Raj Patel on 20 April 2026.",
  ]] },
  { id: "dlog", keys: ["Tom Reyes", "TR", "02 Feb 2026", "Ana Ortiz", "1, 2, 3, 5"], pages: [[
    "Site Signature and Delegation Log   Protocol QX-66-301   Site 101",
    "Name / Initials / Role / Delegated tasks / Start date / PI initials",
    "Helen Marsh / HM / Principal Investigator / All / 02 Feb 2026 / HM",
    "Tom Reyes / TR / Study Coordinator / 1, 2, 3, 5 / 02 Feb 2026 / HM",
    "Ana Ortiz / AO / Study Nurse / 2, 4, 6 / 15 Feb 2026 / HM",
    "Ben Clarke / BC / Pharmacist / 7, 8 / 01 Mar 2026 / HM",
    "Task codes: 1 consent, 2 eligibility, 3 data entry, 4 vital signs, 5 source documents,",
    "6 sample handling, 7 study drug dispensing, 8 drug accountability",
  ]] },
  { id: "lab", keys: ["13.5 to 17.5", "4.0 to 11.0", "150 to 400", "0.6 to 1.2", "1 June 2026"], pages: [[
    "Laboratory Normal Ranges   Central Laboratory Services, Springfield",
    "Effective from 1 June 2026   Accreditation CAP 7712045",
    "Test / Units / Male / Female",
    "Haemoglobin / g/dL / 13.5 to 17.5 / 12.0 to 15.5",
    "White blood cells / x10^9/L / 4.0 to 11.0 / 4.0 to 11.0",
    "Platelets / x10^9/L / 150 to 400 / 150 to 400",
    "Creatinine / mg/dL / 0.6 to 1.2 / 0.5 to 1.1",
    "ALT / U/L / 7 to 56 / 7 to 45",
    "Laboratory director: Dr. Simon Wells",
  ]] },
  { id: "synopsis", keys: ["QX-66-301", "Lorvatinib", "420", "52 weeks", "FEV1"], pages: [[
    "Protocol Synopsis",
    "Protocol number: QX-66-301   Version 2.0, 10 February 2026",
    "Title: A Randomised, Double-Blind, Placebo-Controlled Phase 3 Study of Lorvatinib",
    "in Adults with Moderate Asthma",
    "Primary objective: to compare the change in FEV1 from baseline to week 24",
    "between Lorvatinib 50 mg once daily and placebo.",
    "Planned number of participants: 420, randomised 1:1 at about 60 sites in 8 countries.",
    "Treatment duration: 52 weeks, followed by a 4 week safety follow-up.",
    "Key inclusion criteria: age 18 to 75 years; pre-bronchodilator FEV1 of 40 to 80 percent predicted.",
  ]] },
];

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
async function pageImage(lines: string[], condition: string): Promise<Buffer> {
  const W = 1240, H = 1754;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="100%" height="100%" fill="white"/>${
    lines.map((l, i) => `<text x="90" y="${140 + i * 46}" font-family="Arial" font-size="${i === 0 ? 30 : 24}"${i === 0 ? ' font-weight="bold"' : ""}>${esc(l)}</text>`).join("")}</svg>`;
  let img = sharp(Buffer.from(svg)).flatten({ background: "#ffffff" });
  if (condition === "skewed") return img.rotate(1.5, { background: "#ffffff" }).greyscale().jpeg({ quality: 35 }).toBuffer();
  if (condition === "degraded") {
    const small = await img.resize(Math.round(W * 0.66)).blur(0.9).greyscale().jpeg({ quality: 30 }).toBuffer();
    return small;
  }
  return img.png().toBuffer();
}
async function scanPdf(doc: Doc, condition: string): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  for (const lines of doc.pages) {
    const bytes = await pageImage(lines, condition);
    const image = condition === "clean" ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
    const page = pdf.addPage([595, 842]);
    page.drawImage(image, { x: 0, y: 0, width: 595, height: 842 });
  }
  return pdf.save();
}

const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(/\s+/).filter(Boolean);
export function wordAccuracy(ref: string, out: string): number {
  const a = words(ref), b = words(out);
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return Math.max(0, 1 - prev[b.length] / Math.max(1, a.length));
}
const squash = (s: string) => s.toLowerCase().replace(/\s+/g, " ");

describe.skipIf(process.env.AI_EVAL !== "1")("OCR accuracy study", () => {
  it("transcribes image-only scans of known text in three scan conditions", async () => {
    const envLocal = path.join(root, ".env.local");
    if (!process.env.ANTHROPIC_API_KEY && fs.existsSync(envLocal)) {
      const key = fs.readFileSync(envLocal, "utf8").match(/^\s*ANTHROPIC_API_KEY\s*=\s*"?([^"\s]+)/m)?.[1];
      if (key) process.env.ANTHROPIC_API_KEY = key;
    }
    expect(process.env.ANTHROPIC_API_KEY, "ANTHROPIC_API_KEY is required").toBeTruthy();
    delete process.env.TMF_AI_MODEL; // test what production runs
    const { ocrPdf } = await import("@/lib/api/ai");

    const variant = env("EVAL_VARIANT", "baseline");
    const only = process.env.EVAL_ONLY?.split(",");
    const dir = path.join(root, ".claude/hillclimb/ocr", variant);
    fs.mkdirSync(dir, { recursive: true });
    const resultsPath = path.join(dir, "results.jsonl"), errorsPath = path.join(dir, "errors.jsonl");
    const conditions = ["clean", "skewed", "degraded"];
    const docs = DOCS.filter((d) => !only || only.includes(d.id));

    await Promise.all(docs.flatMap((doc) => conditions.map(async (condition) => {
      const t0 = Date.now();
      try {
        const { pages, model } = await ocrPdf(await scanPdf(doc, condition));
        const all = squash(pages.join("\n"));
        const keysFound = doc.keys.filter((k) => all.includes(squash(k)));
        const perPage = doc.pages.map((lines, i) => {
          const ref = lines.join("\n"), out = pages[i] ?? "";
          return { page: i + 1, accuracy: wordAccuracy(ref, out), invented: words(out).length > words(ref).length * 1.1 };
        });
        fs.appendFileSync(resultsPath, JSON.stringify({
          doc: doc.id, condition, model, latency_s: Math.round((Date.now() - t0) / 100) / 10,
          page_count_ok: pages.length === doc.pages.length, pages_out: pages.length, per_page: perPage,
          keys: { found: keysFound.length, total: doc.keys.length, missing: doc.keys.filter((k) => !keysFound.includes(k)) },
          transcript: pages,
        }) + "\n");
      } catch (e) {
        fs.appendFileSync(errorsPath, JSON.stringify({ doc: doc.id, condition, error: String((e as Error).message).slice(0, 500) }) + "\n");
      }
    })));

    const rows = fs.existsSync(resultsPath) ? fs.readFileSync(resultsPath, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
    const errors = fs.existsSync(errorsPath) ? fs.readFileSync(errorsPath, "utf8").split("\n").filter(Boolean).length : 0;
    const by = (c: string) => {
      const rs = rows.filter((r) => r.condition === c);
      const pages = rs.flatMap((r) => r.per_page);
      const acc = pages.length ? pages.reduce((s: number, p: { accuracy: number }) => s + p.accuracy, 0) / pages.length : 0;
      const keys = rs.reduce((s, r) => s + r.keys.found, 0) / Math.max(1, rs.reduce((s, r) => s + r.keys.total, 0));
      return { files: rs.length, pages: pages.length, acc, keys, min: pages.length ? Math.min(...pages.map((p: { accuracy: number }) => p.accuracy)) : 0 };
    };
    const c = by("clean"), s = by("skewed"), d = by("degraded");
    const pageCountOk = rows.every((r) => r.page_count_ok);
    const invented = rows.flatMap((r) => r.per_page).filter((p: { invented: boolean }) => p.invented).length;
    const pass = c.acc >= 0.98 && c.keys === 1 && s.acc >= 0.95 && s.keys >= 0.95 && d.acc >= 0.9 && pageCountOk && invented === 0 && errors === 0;
    const f = (x: number) => `${(x * 100).toFixed(1)}%`;
    const summary = [
      `ocr ${variant}: ${pass ? "PASS" : "FAIL"} · ${rows.length} files (${errors} errors) · model ${rows[0]?.model ?? "-"}`,
      `clean    : word accuracy ${f(c.acc)} (lowest page ${f(c.min)}), key fields ${f(c.keys)}, ${c.pages} pages`,
      `skewed   : word accuracy ${f(s.acc)} (lowest page ${f(s.min)}), key fields ${f(s.keys)}, ${s.pages} pages`,
      `degraded : word accuracy ${f(d.acc)} (lowest page ${f(d.min)}), key fields ${f(d.keys)}, ${d.pages} pages`,
      `page count right on every file: ${pageCountOk ? "yes" : "no"} · pages with invented text: ${invented}`,
    ].join("\n");
    console.log(summary);
    fs.writeFileSync(path.join(dir, "summary.txt"), summary + "\n");
    expect(rows.length).toBeGreaterThan(0);
  }, 60 * 60 * 1000);
});
