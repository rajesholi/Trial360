// AI accuracy study (protocol §3.4): build a label review sheet for the second-person check. One row per document with
// its draft label(s), the artifact name(s) and the opening text, plus empty "correct?" and "comment" columns.
// Usage: node scripts/ai-eval/label-review.mjs <corpus folder>   → <corpus>/label-review.csv (open in Excel)
import fs from "node:fs";
import path from "node:path";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";

const corpus = path.resolve(process.argv[2] ?? "../tmf360-ai-corpus");
const dir = path.resolve(import.meta.dirname, "../../docs/validation/ai-eval");
const parse = (t) => t.trim().split(/\r?\n/).map((l) => l.match(/("([^"]|"")*"|[^,]*)(,|$)/g).map((c) => c.replace(/,$/, "").replace(/^"|"$/g, "").replace(/""/g, '"'))).map((r) => r.slice(0, -1).length ? r : r);
const [mh, ...manifest] = parse(fs.readFileSync(path.join(dir, "manifest.csv"), "utf8"));
const names = new Map(parse(fs.readFileSync(path.join(dir, "candidates.csv"), "utf8")).slice(1).map((r) => [r[0], r[1]]));
const col = Object.fromEntries(mh.map((h, i) => [h, i]));

const q = (s) => `"${String(s ?? "").replace(/"/g, '""')}"`;
const lines = [["file", "origin", "variant", "draft label(s)", "artifact name(s)", "opening text", "correct? (Y/N)", "correct label if N", "comment"].map(q).join(",")];
for (const r of manifest) {
  let text = "";
  try {
    const doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(path.join(corpus, r[col.file]))) }).promise;
    text = (await (await doc.getPage(1)).getTextContent()).items.map((x) => x.str).join(" ").replace(/\s+/g, " ").trim().slice(0, 400);
  } catch (e) { text = `(could not read: ${e.message})`; }
  const labels = r[col.labels].split(";");
  lines.push([r[col.file], r[col.origin], r[col.variant], labels.join("; "), labels.map((l) => names.get(l) ?? "?").join("; "), text, "", "", ""].map(q).join(","));
}
fs.writeFileSync(path.join(corpus, "label-review.csv"), "﻿" + lines.join("\r\n") + "\r\n");
console.log(`${lines.length - 1} rows → ${path.join(corpus, "label-review.csv")}`);
