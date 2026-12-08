// Part 33d: PDF/A converter and validator clients (Gotenberg 8, veraPDF REST), with recorded requests.
import { afterEach, describe, expect, it } from "vitest";
import { compliantFlag, convertToPdfA, validatePdfA } from "@/lib/api/pdfa";

const PDF = new TextEncoder().encode("%PDF-1.7 converted");
type Seen = { url: string; headers: Record<string, string>; fields: Record<string, string> };
function fake(body: BodyInit, status = 200) {
  const seen: Seen[] = [];
  const f = (async (url: string, init: RequestInit) => {
    const fields: Record<string, string> = {};
    for (const [k, v] of (init.body as FormData).entries()) fields[k] = typeof v === "string" ? v : `file:${(v as File).name}`;
    seen.push({ url, headers: init.headers as Record<string, string>, fields });
    return new Response(body, { status });
  }) as unknown as typeof fetch;
  return { f, seen };
}
const env = { ...process.env };
afterEach(() => { process.env = { ...env }; });

describe("convertToPdfA", () => {
  it("sends PDFs to the PDF engines route and Office files and images to LibreOffice, asking for PDF/A-2b", async () => {
    process.env.GOTENBERG_URL = "https://pdf.example.test/";
    const { f, seen } = fake(PDF);
    await convertToPdfA(new Uint8Array([1]), "protocol.pdf", f);
    await convertToPdfA(new Uint8Array([1]), "cv.docx", f);
    await convertToPdfA(new Uint8Array([1]), "scan.png", f);
    expect(seen.map((s) => s.url)).toEqual([
      "https://pdf.example.test/forms/pdfengines/convert", "https://pdf.example.test/forms/libreoffice/convert", "https://pdf.example.test/forms/libreoffice/convert"]);
    expect(seen[1].fields).toEqual({ files: "file:cv.docx", pdfa: "PDF/A-2b" });
    expect(seen[0].headers).toEqual({});
  });

  it("uses basic auth when configured and refuses non-PDF answers and errors", async () => {
    Object.assign(process.env, { GOTENBERG_URL: "https://pdf.example.test", GOTENBERG_USERNAME: "tmf", GOTENBERG_PASSWORD: "s3cret" });
    const ok = fake(PDF);
    await convertToPdfA(new Uint8Array([1]), "a.pdf", ok.f);
    expect(ok.seen[0].headers.Authorization).toBe(`Basic ${Buffer.from("tmf:s3cret").toString("base64")}`);
    await expect(convertToPdfA(new Uint8Array([1]), "a.pdf", fake("<html>").f)).rejects.toThrow(/did not return a PDF/);
    await expect(convertToPdfA(new Uint8Array([1]), "a.pdf", fake("busy", 503).f)).rejects.toThrow(/answered 503/);
    delete process.env.GOTENBERG_URL;
    await expect(convertToPdfA(new Uint8Array([1]), "a.pdf", ok.f)).rejects.toThrow(/No PDF\/A converter/);
  });
});

describe("validatePdfA", () => {
  it("records not_validated when no validator is configured", async () => {
    delete process.env.VERAPDF_URL;
    expect((await validatePdfA(PDF)).validation).toBe("not_validated");
  });

  it("reads veraPDF's compliance flag from the 2b profile report", async () => {
    process.env.VERAPDF_URL = "https://verapdf.example.test";
    const pass = fake(JSON.stringify({ report: { jobs: [{ validationResult: [{ compliant: true, profileName: "PDF/A-2B" }] }] } }));
    expect(await validatePdfA(PDF, pass.f)).toEqual({ validation: "passed", detail: "veraPDF: compliant with PDF/A-2b" });
    expect(pass.seen[0].url).toBe("https://verapdf.example.test/api/validate/2b");
    expect((await validatePdfA(PDF, fake(JSON.stringify({ report: { jobs: [{ validationResult: { isCompliant: false } }] } })).f)).validation).toBe("failed");
    await expect(validatePdfA(PDF, fake(JSON.stringify({ report: {} })).f)).rejects.toThrow(/no compliance result/);
  });

  it("finds the flag at any depth and ignores non-boolean values", () => {
    expect(compliantFlag({ a: [{ b: { compliant: "yes" } }, { c: { compliant: false } }] })).toBe(false);
    expect(compliantFlag(null)).toBeNull();
  });
});
