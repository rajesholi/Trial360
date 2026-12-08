// Part 33d (D152): operational qualification of the PDF/A converter. Builds a reference set (PDF with text, Word,
// Excel, PNG, JPEG), converts each through GOTENBERG_URL to PDF/A-2b and validates every result with veraPDF —
// either a veraPDF REST service (VERAPDF_URL) or the veraPDF command line (VERAPDF_CLI = path to verapdf / verapdf.bat).
// Writes docs/validation/pdfa-oq-<date>.md. Exit code 1 when any file fails.
// Usage: GOTENBERG_URL=... [GOTENBERG_USERNAME/PASSWORD] VERAPDF_CLI=... node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/pdfa-oq.mjs
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import JSZip from "jszip";
import { compliantFlag, convertToPdfA, PDFA_LEVEL, validatePdfA } from "../lib/api/pdfa.ts";

const root = new URL("..", import.meta.url).pathname.replace(/^\/(\w:)/, "$1");
const today = new Date().toISOString().slice(0, 10);
const sha = (b) => createHash("sha256").update(b).digest("hex");

function pdf(label) {
  const objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>"];
  const st = `BT /F1 18 Tf 72 700 Td (${label}) Tj ET`;
  objs.push(`<< /Length ${st.length} >>\nstream\n${st}\nendstream`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  let out = "%PDF-1.4\n";
  const offsets = objs.map((o, i) => { const at = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}
async function docx(text) {
  const z = new JSZip();
  z.file("[Content_Types].xml", '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  z.file("_rels/.rels", '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  z.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`);
  return z.generateAsync({ type: "uint8array" });
}
async function xlsx() {
  const { buildXlsx } = await import("../lib/xlsx.ts");
  return buildXlsx([{ name: "Sheet", columns: ["Site", "Subjects"], rows: [["101", 12], ["102", 9]] }]);
}
// 2×2 images.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEklEQVR4nGP4z8DwnwEIGBgYABb6Av/3Wd0eAAAAAElFTkSuQmCC", "base64");
const JPEG = Buffer.from("/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/yQALCAACAAIBAREA/8wABgAQEAX/2gAIAQEAAD8A0s8g/9k=", "base64");

function cliValidate(bytes, name) {
  const dir = mkdtempSync(join(tmpdir(), "pdfa-oq-"));
  const file = join(dir, name);
  writeFileSync(file, bytes);
  let out;
  try {
    out = execFileSync(process.env.VERAPDF_CLI, ["--flavour", "2b", "--format", "json", file], { encoding: "utf8", shell: process.platform === "win32" });
  } catch (e) {
    out = e.stdout?.toString() ?? "";   // veraPDF exits non-zero when a file is not compliant
  }
  const flag = compliantFlag(JSON.parse(out.slice(out.indexOf("{"))));
  if (flag === null) throw new Error("veraPDF report has no compliance result");
  return { validation: flag ? "passed" : "failed", detail: flag ? "veraPDF CLI: compliant with PDF/A-2b" : "veraPDF CLI: not compliant" };
}

if (!process.env.GOTENBERG_URL) { console.error("Set GOTENBERG_URL"); process.exit(2); }
if (!process.env.VERAPDF_URL && !process.env.VERAPDF_CLI) { console.error("Set VERAPDF_URL or VERAPDF_CLI"); process.exit(2); }

const set = [
  ["text.pdf", pdf("TMF360 PDF/A OQ reference")], ["letter.docx", await docx("TMF360 PDF/A OQ reference letter")],
  ["log.xlsx", await xlsx()], ["scan.png", PNG], ["photo.jpg", JPEG],
];
const rows = [];
let failed = 0;
for (const [name, bytes] of set) {
  try {
    const out = await convertToPdfA(new Uint8Array(bytes), name);
    const v = process.env.VERAPDF_URL ? await validatePdfA(out) : cliValidate(out, `${name}.pdfa.pdf`);
    if (v.validation !== "passed") failed++;
    rows.push(`| ${name} | ${sha(bytes).slice(0, 12)} | ${sha(out).slice(0, 12)} | ${out.length} | ${v.validation === "passed" ? "PASS" : "FAIL"} | ${v.detail} |`);
  } catch (e) {
    failed++;
    rows.push(`| ${name} | ${sha(bytes).slice(0, 12)} | — | — | FAIL | ${e.message} |`);
  }
}
const report = [
  `# PDF/A converter OQ — ${today}`, "",
  `Converter: ${process.env.GOTENBERG_URL.replace(/\/\/[^@]*@/, "//")} (Gotenberg, LibreOffice) → ${PDFA_LEVEL}. Validator: ${process.env.VERAPDF_URL ? "veraPDF REST" : "veraPDF CLI"}.`,
  `Result: **${failed === 0 ? "PASS" : `FAIL (${failed} of ${set.length})`}**`, "",
  "| Input | Input SHA-256 | Output SHA-256 | Output bytes | Result | Detail |", "|---|---|---|---:|---|---|", ...rows, "",
  "Reviewed by: ______________________  Date: __________", "",
].join("\n");
const out = join(root, `docs/validation/pdfa-oq-${today}.md`);
writeFileSync(out, report);
console.log(report);
console.log(`→ ${out}`);
process.exit(failed ? 1 : 0);
