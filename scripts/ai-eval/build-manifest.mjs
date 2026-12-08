// AI accuracy study: build docs/validation/ai-eval/manifest.csv from the corpus (protocol §3.4).
// Labels are DRAFT until a second person checks them (checked_by column). The repeatability subset is every
// k-th standard document in file order, so it is not hand-picked.
// Usage: node scripts/ai-eval/build-manifest.mjs <corpus folder>
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const corpus = path.resolve(process.argv[2] ?? "../tmf360-ai-corpus");
const out = path.resolve(import.meta.dirname, "../../docs/validation/ai-eval/manifest.csv");
const NIDCR = "https://www.nidcr.nih.gov/research/conducting-nidcr-clinical-research/tools-templates";
const NCCIH = "https://www.nccih.nih.gov/grants/toolbox/forms-and-logs";

// Template labels (Reference Model 3.3.1). "template" = published blank or instruction text, reported separately.
const TEMPLATES = {
  "nidcr-delegation-log": ["05.02.18", "standard"],
  "nccih-delegation-log": ["05.02.18", "template"],
  "nidcr-screening-enrollment-log": ["05.04.01", "standard"],
  "nccih-screening-enrollment-log": ["05.04.01", "standard"],
  "nidcr-training-log": ["05.03.03;01.04.04", "standard"],
  "nccih-training-log": ["05.03.03;01.04.04", "standard"],
  "nidcr-monitoring-visit-log": ["05.04.04", "standard"],
  "nccih-monitoring-visit-log": ["05.04.04", "standard"],
  "nidcr-pd-tracking-log": ["05.04.06", "standard"],
  "nccih-pd-tracking-log": ["05.04.06", "template"],
  "nidcr-pd-form": ["05.04.06", "template"],
  "nccih-ip-accountability-stock": ["06.01.05", "standard"],
  "nccih-ip-accountability-subject": ["06.01.05", "standard"],
  "nccih-crf-demographics": ["02.01.07", "standard"],
  "nccih-crf-vital-signs": ["02.01.07", "standard"],
  "nccih-crf-conmeds": ["02.01.07", "standard"],
  "nccih-crf-study-completion": ["02.01.07", "standard"],
  "nccih-incl-excl-checklist": ["05.04.13;02.01.07", "template"],
  "nidcr-sae-form": ["07.02.02", "template"],
  "nccih-sae-form": ["07.02.02", "template"],
  "nidcr-pregnancy-form": ["07.02.03", "template"],
  "nidcr-dsmb-report": ["01.03.03", "template"],
  "nidcr-dsmc-report": ["01.03.03", "template"],
  "nidcr-csoc-final-report": ["01.03.03", "template"],
  "nidcr-monitoring-plan": ["01.01.08", "template"],
  "nidcr-data-management-plan": ["10.01.01", "template"],
  "nidcr-quality-management-plan": ["01.01.03", "template"],
  "nidcr-dsmp": ["07.01.01;01.01.09", "template"],
  "nidcr-mop": ["01.01.05", "template"],
  "nccih-protocol-amendment-summary": ["02.01.04", "template"],
};

const sha = (f) => createHash("sha256").update(fs.readFileSync(path.join(corpus, f))).digest("hex");
const rows = [];
const parse = (t) => t.trim().split(/\r?\n/).slice(1).map((l) => l.split(","));
if (fs.existsSync(path.join(corpus, "ctgov.manifest.csv")))
  for (const [file, , labels, variant, source] of parse(fs.readFileSync(path.join(corpus, "ctgov.manifest.csv"), "utf8")))
    rows.push({ file, labels, variant, source, origin: "real" });
for (const f of fs.readdirSync(path.join(corpus, "templates")).sort()) {
  const base = f.replace(/\.pdf$/, "");
  const t = TEMPLATES[base];
  if (!t) { console.warn(`no label for templates/${f}`); continue; }
  rows.push({ file: `templates/${f}`, labels: t[0], variant: t[1], source: base.startsWith("nidcr") ? NIDCR : NCCIH, origin: "template" });
}
// Further sources (protocol §3.2) add their own <name>.manifest.csv with the same columns as ctgov.manifest.csv.
for (const m of fs.readdirSync(corpus).filter((x) => x.endsWith(".manifest.csv") && x !== "ctgov.manifest.csv").sort())
  for (const [file, , labels, variant, source] of parse(fs.readFileSync(path.join(corpus, m), "utf8")))
    rows.push({ file, labels, variant, source, origin: m.replace(".manifest.csv", "") });

rows.sort((a, b) => a.file.localeCompare(b.file));
const standard = rows.filter((r) => r.variant === "standard");
const k = Math.max(1, Math.floor(standard.length / 20));
const repeat = new Set(standard.filter((_, i) => i % k === 0).slice(0, 20).map((r) => r.file));

const q = (s) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
fs.writeFileSync(out, [
  "file,sha256,labels,variant,origin,repeat,source,labelled_by,checked_by",
  ...rows.map((r) => [r.file, sha(r.file), r.labels, r.variant, r.origin, repeat.has(r.file) ? "y" : "", r.source, "Claude (draft)", ""].map(q).join(",")),
].join("\n") + "\n");

const types = new Map();
for (const r of standard) types.set(r.labels.split(";")[0], (types.get(r.labels.split(";")[0]) ?? 0) + 1);
console.log(`${rows.length} documents: ${standard.length} standard, ${rows.length - standard.length} variants; ${types.size} artifact types in the standard set`);
console.log(`types with >= 3 standard documents: ${[...types.values()].filter((n) => n >= 3).length}; repeat subset ${repeat.size}`);
