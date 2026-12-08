// AI accuracy study: remove the NIH "Tool Summary Sheet" instruction pages from converted templates. A filed log
// never contains them, and they name the document type outright, which would make the test unrealistically easy.
// Usage: node scripts/ai-eval/strip-tool-sheets.mjs <corpus folder>
import fs from "node:fs";
import path from "node:path";
import { PDFDocument } from "pdf-lib";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";

const dir = path.join(path.resolve(process.argv[2] ?? "../tmf360-ai-corpus"), "templates");
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".pdf"))) {
  const bytes = new Uint8Array(fs.readFileSync(path.join(dir, f)));
  const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
  const drop = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const text = (await (await doc.getPage(i)).getTextContent()).items.map((x) => x.str).join(" ");
    if (/Tool Summary Sheet|Best Practice Recommendations|Tool Revision History/i.test(text)) drop.push(i - 1);
  }
  if (!drop.length) { console.log(`${f}: kept (${doc.numPages} p)`); continue; }
  if (drop.length === doc.numPages) { console.log(`${f}: every page is instructions — left unchanged, review by hand`); continue; }
  const pdf = await PDFDocument.load(bytes, { ignoreEncryption: true });
  for (const i of [...drop].reverse()) pdf.removePage(i);
  fs.writeFileSync(path.join(dir, f), await pdf.save());
  console.log(`${f}: removed page(s) ${drop.map((i) => i + 1).join(",")} of ${doc.numPages}`);
}
