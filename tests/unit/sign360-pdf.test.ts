// Part 36a (D175): the signed copy — stamps on the right pages, certificate appended, source pages otherwise unchanged.
import { describe, expect, it } from "vitest";
import { PDFDocument, degrees } from "pdf-lib";
import { buildSignedPdf, inspectPdf, utc, winAnsi } from "@/lib/sign360/pdf";

async function sourcePdf(pages = 2, rotate?: number) {
  const pdf = await PDFDocument.create();
  for (let i = 0; i < pages; i++) {
    const p = pdf.addPage([612, 792]);
    p.drawText(`Page ${i + 1}`, { x: 50, y: 700 });
    if (rotate && i === pages - 1) p.setRotation(degrees(rotate));
  }
  return pdf.save();
}

const req = { id: "6f1c0d2e-0000-4000-8000-000000000001", title: "Protocol signature page", studyCode: "EXP-301", sourceName: "protocol-sig.pdf",
  sourceHash: "a".repeat(64), sender: "Lead Example", createdAt: "2026-11-04T10:00:00.000Z", completedAt: "2026-11-04T14:40:00.000Z" };
const signers = [
  { id: "s1", name: "Dr. A. Example", email: "pi@example.test", meaning: "I approve this protocol amendment", signedAt: "2026-11-04T14:32:08.123Z", signatureHash: "b".repeat(64) },
  { id: "s2", name: "Zoë Müller-Łukasz", email: "mm@example.test", meaning: "Reviewed for the sponsor", signedAt: "2026-11-04T14:39:00.000Z", signatureHash: "c".repeat(64) },
];
const events = Array.from({ length: 60 }, (_, i) => ({ at: "2026-11-04T14:00:00.000Z", event: i % 2 ? "viewed" : "signed", actor: "pi@example.test", detail: `Event ${i} ${"d".repeat(64)}` }));

describe("Sign360 signed copy", () => {
  it("reports pages and rotated pages", async () => {
    expect(await inspectPdf(await sourcePdf(3, 90))).toEqual({ pageCount: 3, rotatedPages: [3] });
  });

  it("refuses a file that is not a PDF", async () => {
    await expect(inspectPdf(new TextEncoder().encode("not a pdf"))).rejects.toThrow();
  });

  it("keeps the source pages and appends a certificate that grows with the event log", async () => {
    const out = await buildSignedPdf(await sourcePdf(2), req, signers,
      [{ signerId: "s1", page: 1, x: 0.1, y: 0.8, w: 0.3, h: 0.08 }, { signerId: "s2", page: 2, x: 0.55, y: 0.8, w: 0.3, h: 0.08 }], events);
    const pdf = await PDFDocument.load(out);
    expect(pdf.getPageCount()).toBeGreaterThanOrEqual(4);   // 2 source pages + a certificate longer than one page
    expect(pdf.getPage(0).getSize()).toEqual({ width: 612, height: 792 });
    expect(pdf.getTitle()).toBe(req.title);
    expect(pdf.getKeywords()).toContain(`sign360:${req.id}`);
  });

  it("refuses a field on a page the document does not have, or on a rotated page", async () => {
    await expect(buildSignedPdf(await sourcePdf(1), req, signers, [{ signerId: "s1", page: 2, x: 0.1, y: 0.1, w: 0.2, h: 0.05 }], [])).rejects.toThrow(/page 2/);
    await expect(buildSignedPdf(await sourcePdf(1, 90), req, signers, [{ signerId: "s1", page: 1, x: 0.1, y: 0.1, w: 0.2, h: 0.05 }], [])).rejects.toThrow(/rotated/);
  });

  it("needs no fields: the certificate alone carries the signatures", async () => {
    const pdf = await PDFDocument.load(await buildSignedPdf(await sourcePdf(1), req, signers, [], []));
    expect(pdf.getPageCount()).toBe(2);
  });

  it("formats UTC times and survives names outside WinAnsi", () => {
    expect(utc("2026-11-04T14:32:08.123Z")).toBe("2026-11-04 14:32:08 UTC");
    expect(winAnsi("Zoë Łukasz 张")).toBe("Zoë ?ukasz ?");
  });
});
