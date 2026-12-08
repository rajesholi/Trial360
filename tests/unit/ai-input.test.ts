// Fix 1: how the AI reads each file type for classification.
import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
import { afterEach, describe, expect, it } from "vitest";
import { classificationInput } from "@/lib/api/ai";
import { NOT_AVAILABLE, readMode } from "@/lib/ai-thresholds";

// A 1x1 PNG.
const PNG = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));

describe("readMode", () => {
  it.each([
    ["report.pdf", null, "pdf"], ["scan", "application/pdf", "pdf"], ["photo.JPG", null, "image"], ["chart.png", null, "image"],
    ["cv.docx", null, "text"], ["notes.txt", null, "text"], ["log.csv", null, "text"], ["readme", "text/plain", "text"],
    ["old.doc", null, "office"], ["budget.xlsx", null, "office"], ["slides.pptx", null, "office"], ["scan.tiff", null, "none"], ["x.exe", null, "none"],
  ])("%s (%s) → %s", (name, type, mode) => expect(readMode(name, type)).toBe(mode));
});

describe("classificationInput", () => {
  const converter = process.env.GOTENBERG_URL;
  afterEach(() => { if (converter === undefined) delete process.env.GOTENBERG_URL; else process.env.GOTENBERG_URL = converter; });

  it("passes a PDF through unchanged", async () => {
    const bytes = new Uint8Array([37, 80, 68, 70]);
    expect(await classificationInput(bytes, "a.pdf", "application/pdf")).toEqual({ pdf: bytes });
  });

  it("turns an image into a one-page PDF", async () => {
    const input = await classificationInput(PNG, "photo.png", "image/png");
    expect((await PDFDocument.load(input.pdf!)).getPageCount()).toBe(1);
  });

  it("sends the text of Word and text files", async () => {
    expect(await classificationInput(new TextEncoder().encode("Delegation log for site 101"), "log.txt", "text/plain")).toEqual({ text: "Delegation log for site 101" });
    const zip = new JSZip();
    zip.file("word/document.xml", "<w:document><w:body><w:p><w:r><w:t>Curriculum Vitae</w:t></w:r></w:p></w:body></w:document>");
    const docx = await zip.generateAsync({ type: "uint8array" });
    expect(await classificationInput(docx, "cv.docx", null)).toEqual({ text: "Curriculum Vitae" });
  });

  it("refuses a text file with no text", async () => {
    await expect(classificationInput(new Uint8Array(), "empty.txt", "text/plain")).rejects.toThrow(/No text was found/);
  });

  it("older Office files need the document converter; TIFF is not available", async () => {
    delete process.env.GOTENBERG_URL;
    await expect(classificationInput(new Uint8Array([1]), "budget.xlsx", null)).rejects.toThrow(NOT_AVAILABLE);
    await expect(classificationInput(new Uint8Array([1]), "scan.tiff", "image/tiff")).rejects.toThrow(NOT_AVAILABLE);
  });
});
