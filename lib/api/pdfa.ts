// Part 33d (D152): PDF/A-2b renditions through a self-hosted Gotenberg converter (LibreOffice). The original file is
// never changed and stays the record; the PDF/A file is a derived file (document_renditions kind "pdfa").
//  * PDF originals: POST /forms/pdfengines/convert, Office files and images: POST /forms/libreoffice/convert, both with
//    form field pdfa=PDF/A-2b (Gotenberg 8). Basic auth when GOTENBERG_USERNAME/GOTENBERG_PASSWORD are set.
//  * Validation: when VERAPDF_URL points to a veraPDF REST service, every rendition is validated against the PDF/A-2b
//    profile (POST /api/validate/2b) and the result is recorded; otherwise it is recorded as "not_validated" and the
//    converter is validated in OQ on a reference set (scripts/pdfa-oq.mjs).
export const PDFA_LEVEL = "PDF/A-2b";
const CONVERT_TIMEOUT_MS = 90_000;

export const pdfaConfigured = () => !!process.env.GOTENBERG_URL;

function basicAuth(user?: string, pass?: string): Record<string, string> {
  return user && pass ? { Authorization: `Basic ${Buffer.from(`${user}:${pass}`).toString("base64")}` } : {};
}

const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46];   // %PDF
const looksLikePdf = (b: Uint8Array) => PDF_MAGIC.every((c, i) => b[i] === c);

/** Converts one file (PDF, Office document or image) to PDF/A-2b. Throws with a readable reason. */
export async function convertToPdfA(bytes: Uint8Array, fileName: string, fetcher: typeof fetch = fetch): Promise<Uint8Array> {
  const base = (process.env.GOTENBERG_URL ?? "").replace(/\/+$/, "");
  if (!base) throw new Error("No PDF/A converter is configured");
  const route = /\.pdf$/i.test(fileName) ? "/forms/pdfengines/convert" : "/forms/libreoffice/convert";
  const form = new FormData();
  form.append("files", new Blob([bytes as BlobPart]), fileName);
  form.append("pdfa", PDFA_LEVEL);
  const res = await fetcher(`${base}${route}`, {
    method: "POST", body: form, signal: AbortSignal.timeout(CONVERT_TIMEOUT_MS),
    headers: basicAuth(process.env.GOTENBERG_USERNAME, process.env.GOTENBERG_PASSWORD),
  });
  if (!res.ok) throw new Error(`The PDF/A converter answered ${res.status}`);
  const out = new Uint8Array(await res.arrayBuffer());
  if (!looksLikePdf(out)) throw new Error("The PDF/A converter did not return a PDF");
  return out;
}

export type PdfaValidation = { validation: "passed" | "failed" | "not_validated"; detail: string };

/** Finds veraPDF's compliance flag in its JSON report (the report layout differs between versions). */
export function compliantFlag(report: unknown): boolean | null {
  if (report && typeof report === "object") {
    for (const [k, v] of Object.entries(report as Record<string, unknown>)) {
      if ((k === "compliant" || k === "isCompliant") && typeof v === "boolean") return v;
    }
    for (const v of Object.values(report as Record<string, unknown>)) {
      const found = compliantFlag(v);
      if (found !== null) return found;
    }
  }
  return null;
}

/** Validates a PDF/A-2b file with veraPDF when VERAPDF_URL is set. */
export async function validatePdfA(bytes: Uint8Array, fetcher: typeof fetch = fetch): Promise<PdfaValidation> {
  const base = (process.env.VERAPDF_URL ?? "").replace(/\/+$/, "");
  if (!base) return { validation: "not_validated", detail: "Converter validated in OQ on a reference set; this file was not checked individually" };
  const form = new FormData();
  form.append("file", new Blob([bytes as BlobPart]), "rendition.pdf");
  const res = await fetcher(`${base}/api/validate/2b`, {
    method: "POST", body: form, signal: AbortSignal.timeout(CONVERT_TIMEOUT_MS),
    headers: { Accept: "application/json", ...basicAuth(process.env.VERAPDF_USERNAME, process.env.VERAPDF_PASSWORD) },
  });
  if (!res.ok) throw new Error(`The PDF/A validator answered ${res.status}`);
  const flag = compliantFlag(await res.json());
  if (flag === null) throw new Error("The PDF/A validator report has no compliance result");
  return flag ? { validation: "passed", detail: "veraPDF: compliant with PDF/A-2b" } : { validation: "failed", detail: "veraPDF: not compliant with PDF/A-2b" };
}
