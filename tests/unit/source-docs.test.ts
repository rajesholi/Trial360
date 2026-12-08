// Part 68: source document content validator and worksheet PDF builder.
import { writeFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { ASSESSMENT_LIBRARY, contentProblems, fromLibrary, parseContent, timingText, type Content } from "@/lib/site360/sourceDocs";
import { buildWorksheets, pdfSafe, type WorksheetMeta } from "@/lib/site360/sourceDocPdf";

function sample(): Content {
  const lib = (name: string, taken: string[]) => fromLibrary(ASSESSMENT_LIBRARY.find((l) => l.name === name)!, taken);
  const a1 = lib("Informed consent", []);
  const a2 = lib("Vital signs", [a1.key]);
  const a3 = lib("12-lead ECG", [a1.key, a2.key]);
  const a4 = { ...lib("Eligibility", [a1.key, a2.key, a3.key]), protocol_ref: "Section 5.1, p 22" };
  return {
    assessments: [a1, a2, a3, a4],
    visits: [
      { key: "v1", code: "SCR", name: "Screening", day: -14, window_before: 14, window_after: 0, timing_label: "Day -28 to Day -1", assessments: [a1.key, a4.key, a2.key, a3.key] },
      { key: "v2", code: "D1", name: "Day 1 (randomisation)", day: 1, window_before: 0, window_after: 0, assessments: [a2.key, a3.key] },
      { key: "v3", code: "W4", name: "Week 4", day: 29, window_before: 3, window_after: 3, assessments: [a2.key], notes: "Fasting from midnight." },
    ],
  };
}
const meta: WorksheetMeta = { studyCode: "ABC-123", protocol: "A Phase 2 study of drug X", siteName: "Mayo Test Site", siteCode: "101", piName: "Dr Pat Lee",
  versionNo: 2, status: "approved", approvedAt: "2026-12-06T10:00:00Z", approvedBy: "pi@example.test", protocolLabel: "v3.0 (12-Oct-2026)", generatedAt: "2026-12-06T10:05:00Z" };

describe("content validator", () => {
  it("accepts a well-formed plan and finds no problems", () => {
    const { content, problems } = parseContent(sample(), true);
    expect(content.visits).toHaveLength(3);
    expect(problems).toEqual([]);
  });

  it("rejects unknown keys and bad shapes with a readable message", () => {
    expect(() => parseContent({ visits: [], assessments: [], extra: 1 })).toThrow();
    expect(() => parseContent({ visits: [{ key: "v1", code: "", name: "Screening", day: 1, assessments: [] }], assessments: [] })).toThrow(/code/);
  });

  it("finds duplicate keys and codes, missing assessments and choice fields without options", () => {
    const c = sample();
    c.visits[1].code = "scr";
    c.visits[2].assessments.push("nope");
    c.assessments[1].fields.push({ key: "f99", label: "Position", type: "choice", options: ["Seated"], required: true });
    const p = contentProblems(c);
    expect(p.join("|")).toMatch(/Two visits have the code SCR/);
    expect(p.join("|")).toMatch(/lists an assessment that does not exist/);
    expect(p.join("|")).toMatch(/"Position" needs at least two options/);
  });

  it("approval needs visits with assessments, fields, and every AI item checked", () => {
    const c = sample();
    c.visits[0].ai = { pages: [12], confirmed: false };
    c.visits.push({ key: "v4", code: "ET", name: "Early termination", day: null, window_before: 0, window_after: 0, assessments: [] });
    const p = contentProblems(c, true);
    expect(p).toContain("Visit ET has no assessments");
    expect(p.join("|")).toMatch(/1 AI-drafted item has not been checked/);
    expect(contentProblems({ visits: [], assessments: [] }, true)).toContain("Add at least one visit");
  });

  it("describes timing in words", () => {
    expect(timingText({ day: 29, window_before: 3, window_after: 3 })).toBe("Day 29 ± 3 d");
    expect(timingText({ day: 1, window_before: 0, window_after: 0 })).toBe("Day 1");
    expect(timingText({ day: 8, window_before: 1, window_after: 2 })).toBe("Day 8 (-1 / +2 d)");
    expect(timingText({ day: null, window_before: 0, window_after: 0 })).toBe("Unscheduled");
    expect(timingText({ day: -14, window_before: 0, window_after: 0, timing_label: "Day -28 to Day -1" })).toBe("Day -28 to Day -1");
  });
});

describe("worksheet PDF", () => {
  it("makes a PDF with at least one page per visit and the study in its title", async () => {
    const bytes = await buildWorksheets(sample(), meta);
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(3);
    expect(doc.getTitle()).toContain("ABC-123 v2");
    if (process.env.SRCDOC_PDF_OUT) writeFileSync(process.env.SRCDOC_PDF_OUT, bytes);
  });

  it("can make one visit only, and drafts say DRAFT in the title", async () => {
    const doc = await PDFDocument.load(await buildWorksheets(sample(), { ...meta, status: "draft" }, ["v3"]));
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getTitle()).toContain("DRAFT");
  });

  it("long assessments flow onto more pages", async () => {
    const c = sample();
    c.assessments[1].fields = Array.from({ length: 40 }, (_, i) => ({ key: `f${i}`, label: `Measurement number ${i + 1} with a fairly long label to wrap`, type: "long_text" as const, required: true }));
    const doc = await PDFDocument.load(await buildWorksheets(c, meta, ["v3"]));
    expect(doc.getPageCount()).toBeGreaterThan(1);
  });

  it("keeps text the standard fonts can print", () => {
    expect(pdfSafe("Day 1 – 28 “fasting” ≥ 8 h\nnext")).toBe('Day 1 - 28 "fasting" >= 8 h next');
    expect(pdfSafe("温度 °C ±")).toBe(" °C ±");
  });
});
