// AI accuracy study (docs/validation/ai-accuracy-protocol.md §3.2, source 1): real public documents from ClinicalTrials.gov.
// Selection rule (no hand-picking): walk studies in the API's order; take the first N documents per type that are
// at most 10 MB, at most one document per study per type. Combined files (protocol + SAP) are the multi-document variant.
// Usage: node scripts/ai-eval/fetch-ctgov.mjs <corpus folder>   → <corpus>/ctgov/*.pdf and <corpus>/ctgov.manifest.csv
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const corpus = path.resolve(process.argv[2] ?? "../tmf360-ai-corpus");
const out = path.join(corpus, "ctgov");
fs.mkdirSync(out, { recursive: true });

const WANT = {
  Prot: { n: 15, labels: "02.01.02", variant: "standard" },
  SAP: { n: 12, labels: "11.01.01", variant: "standard" },
  ICF: { n: 15, labels: "02.02.03", variant: "standard" },
  Prot_SAP: { n: 6, labels: "02.01.02;11.01.01", variant: "multi_document" },
};
const MAX_BYTES = 10 * 1024 * 1024;
const got = Object.fromEntries(Object.keys(WANT).map((k) => [k, []]));
const rows = [];

let pageToken = "";
for (let page = 0; page < 40 && Object.entries(WANT).some(([k, w]) => got[k].length < w.n); page++) {
  const url = "https://clinicaltrials.gov/api/v2/studies?filter.advanced=" + encodeURIComponent("AREA[LargeDocHasProtocol]true OR AREA[LargeDocHasSAP]true OR AREA[LargeDocHasICF]true") +
    "&fields=NCTId,LargeDocumentModule&pageSize=100" + (pageToken ? `&pageToken=${pageToken}` : "");
  const res = await fetch(url);
  if (!res.ok) throw new Error(`API ${res.status}`);
  const body = await res.json();
  for (const s of body.studies ?? []) {
    const nct = s.protocolSection.identificationModule.nctId;
    for (const d of s.documentSection?.largeDocumentModule?.largeDocs ?? []) {
      const w = WANT[d.typeAbbrev];
      if (!w || got[d.typeAbbrev].length >= w.n || d.size > MAX_BYTES || got[d.typeAbbrev].some((x) => x.nct === nct)) continue;
      const src = `https://cdn.clinicaltrials.gov/large-docs/${nct.slice(-2)}/${nct}/${d.filename}`;
      const r = await fetch(src);
      if (!r.ok) { console.warn(`skip ${src}: ${r.status}`); continue; }
      const bytes = Buffer.from(await r.arrayBuffer());
      if (bytes.subarray(0, 5).toString() !== "%PDF-") { console.warn(`skip ${src}: not a PDF`); continue; }
      const file = `ctgov/${nct}_${d.filename}`;
      fs.writeFileSync(path.join(corpus, file), bytes);
      got[d.typeAbbrev].push({ nct });
      rows.push([file, createHash("sha256").update(bytes).digest("hex"), w.labels, w.variant, src]);
      console.log(`${d.typeAbbrev} ${got[d.typeAbbrev].length}/${w.n} ${file}`);
    }
  }
  pageToken = body.nextPageToken;
  if (!pageToken) break;
}
const q = (s) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
fs.writeFileSync(path.join(corpus, "ctgov.manifest.csv"), ["file,sha256,labels,variant,source", ...rows.map((r) => r.map(q).join(","))].join("\n") + "\n");
console.log(Object.fromEntries(Object.entries(got).map(([k, v]) => [k, v.length])));
