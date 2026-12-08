// Traceability matrix (Baseline section 17): every requirement ID of the v0.2 Baseline →
// design (docs/part*-plan.md), implementation (migrations, lib, API routes, pages) and verification
// (unit, integration and end-to-end tests). IDs are traced where the code and tests cite them.
// Usage: node scripts/traceability.mjs   → docs/validation/traceability-matrix.md and .csv
//        node scripts/traceability.mjs --set participant360   → the same files in docs/participant360/validation/
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const root = new URL("..", import.meta.url).pathname.replace(/^\/(\w:)/, "$1");
// Requirement sets: TMF360 (the eTMF Baseline, default) and Participant360 (Part 54, its own URS).
const SET = process.argv.includes("--set") ? process.argv[process.argv.indexOf("--set") + 1] : "tmf360";
if (!["tmf360", "participant360"].includes(SET)) throw new Error(`Unknown set ${SET}`);
const DIR = SET === "participant360" ? "docs/participant360/validation" : "docs/validation";
const SOURCE = SET === "participant360"
  ? "the Participant360 requirements (URS, Part 54), which trace to the decisions in docs/participant360/plan.md"
  : "the requirement IDs of the eTMF Development Plan v0.2 Baseline";
// CSV with quoted fields (requirement wording and notes contain commas).
const csvRows = (file) => readFileSync(join(root, file), "utf8").trim().split(/\r?\n/).slice(1).map((line) => {
  const cells = []; let cur = "", quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"' && quoted && line[i + 1] === '"') { cur += '"'; i++; }
    else if (ch === '"') quoted = !quoted;
    else if (ch === "," && !quoted) { cells.push(cur); cur = ""; }
    else cur += ch;
  }
  cells.push(cur);
  return cells;
});
const reqRows = csvRows(`${DIR}/requirements.csv`);
const ids = reqRows.map((r) => r[0]);
const wording = new Map(reqRows.map((r) => [r[0], r[3] ?? ""]));
const known = new Set(ids);

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (["node_modules", ".next", ".git", "test-screenshots"].includes(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out); else if (/\.(ts|tsx|mjs|sql|md)$/.test(name)) out.push(p);
  }
  return out;
}

const kindOf = (rel) =>
  rel.startsWith("tests/") ? "test" :
  /^docs\/part\d/.test(rel) || rel.startsWith("docs/api") ? "design" :
  rel.startsWith("supabase/migrations/") || rel.startsWith("lib/") || rel.startsWith("app/") ? "code" : null;

const trace = new Map(ids.map((id) => [id, { design: new Set(), code: new Set(), test: new Set() }]));
for (const file of [...walk(join(root, "app")), ...walk(join(root, "lib")), ...walk(join(root, "supabase/migrations")), ...walk(join(root, "tests")), ...walk(join(root, "docs"))]) {
  const rel = relative(root, file).replace(/\\/g, "/");
  const kind = kindOf(rel);
  if (!kind) continue;
  const text = readFileSync(file, "utf8");
  const found = new Set();
  for (const m of text.matchAll(/\b([A-Z]{2,4})-(\d{2})(?:\s*(?:\.\.|–|-)\s*(\d{2}))?\b/g)) {
    const from = Number(m[2]), to = m[3] ? Number(m[3]) : from;
    for (let i = from; i <= Math.min(to, from + 20); i++) found.add(`${m[1]}-${String(i).padStart(2, "0")}`);
  }
  for (const id of found) if (known.has(id)) trace.get(id)[kind].add(rel);
}

// Reviewed notes for IDs that the code does not cite (coverage, note, evidence files).
const notes = new Map(csvRows(`${DIR}/coverage-notes.csv`).map(([id, coverage, note, evidence]) =>
  [id, { coverage, note, evidence: (evidence ?? "").split(/\s+/).filter(Boolean) }]));
for (const [id, n] of notes) for (const e of n.evidence) if (trace.has(id)) (e.startsWith("tests/") ? trace.get(id).test : /^(app|lib|supabase)\//.test(e) ? trace.get(id).code : trace.get(id).design).add(e);
// The reviewed coverage wins over citations: a requirement that is not (fully) built is never shown as verified.
const STATUSES = ["Verified by test", "Partial (tested part verified)", "Implemented (no test cites it)", "Designed only", "Not built", "Not provided (by design)", "Process / platform", "Not traced"];
const status = (t, coverage) =>
  coverage === "Not built" ? "Not built" :
  coverage === "By design" ? "Not provided (by design)" :
  coverage === "Process" || coverage === "Platform" ? "Process / platform" :
  t.test.size ? (coverage === "Partial" ? "Partial (tested part verified)" : "Verified by test") :
  t.code.size ? "Implemented (no test cites it)" : t.design.size ? "Designed only" : "Not traced";
const rows = ids.map((id) => ({ id, ...trace.get(id), status: status(trace.get(id), notes.get(id)?.coverage), coverage: notes.get(id)?.coverage ?? "", note: notes.get(id)?.note ?? "", wording: wording.get(id) ?? "" }));
const by = (s) => rows.filter((r) => r.status === s).length;
const today = new Date().toISOString().slice(0, 10);

const short = (set, n = 4) => [...set].sort().slice(0, n).map((f) => f.replace(/^app\/api\/v1\//, "api/").replace(/^supabase\/migrations\//, "mig/")).join("<br>") + (set.size > n ? `<br>+${set.size - n} more` : "");
const md = [
  `# Traceability matrix`,
  ``,
  `Generated ${today} by \`node scripts/traceability.mjs${SET === "tmf360" ? "" : ` --set ${SET}`}\` from ${SOURCE}`,
  `(\`${DIR}/requirements.csv\`, ${ids.length} IDs). A requirement is traced where design documents, code and tests cite its ID.`,
  ``,
  `| Status | Count |`, `|---|---|`,
  ...STATUSES.map((s) => `| ${s} | ${by(s)} |`),
  ``,
  `Statuses follow the reviewed coverage in ${DIR}/coverage-notes.csv (checked against the requirement wording): a requirement that is`,
  `not built, partly built or deliberately not provided is shown as such even where files cite its ID.`,
  ``,
  `| ID | Requirement | Status | Reviewed coverage | Design | Implementation | Tests |`, `|---|---|---|---|---|---|---|`,
  ...rows.map((r) => `| ${r.id} | ${r.wording.length > 110 ? r.wording.slice(0, 107) + "…" : r.wording} | ${r.status} | ${r.coverage ? `**${r.coverage}**: ${r.note}` : ""} | ${short(r.design, 2)} | ${short(r.code)} | ${short(r.test)} |`),
  ``,
  `Coverage summary of reviewed notes: ${[...new Set(rows.map((r) => r.coverage).filter(Boolean))].map((c) => `${c} ${rows.filter((r) => r.coverage === c).length}`).join(" · ")}.`,
  ``,
].join("\n");
writeFileSync(join(root, `${DIR}/traceability-matrix.md`), md);
const csv = ["id,requirement,status,coverage,note,design,implementation,tests", ...rows.map((r) => [r.id, r.wording, r.status, r.coverage, r.note, [...r.design].join(" "), [...r.code].join(" "), [...r.test].join(" ")].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(","))].join("\n");
writeFileSync(join(root, `${DIR}/traceability-matrix.csv`), csv + "\n");
console.log(`${ids.length} requirements: ` + STATUSES.map((s) => `${by(s)} ${s.toLowerCase()}`).join(", "));
