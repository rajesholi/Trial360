// Part 32c (D135): dated evidence pack for sharing under NDA, with a SHA-256 manifest.
// Usage: node scripts/trust-pack.mjs [--iq <file with the latest IQ result>]
// Writes clients/_packs/trust-pack-<date>.zip (git-ignored). Internal files (question bank, trust status,
// readiness checklist) are never included.
import { createHash } from "node:crypto";
import { execSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import JSZip from "jszip";

const root = new URL("..", import.meta.url).pathname.replace(/^\/(\w:)/, "$1");
const today = new Date().toISOString().slice(0, 10);
const iqArg = process.argv.indexOf("--iq");
const iqFile = iqArg > 0 ? process.argv[iqArg + 1] : null;

const latestOq = readdirSync(join(root, "docs/validation")).filter((f) => /^oq-report-.+\.md$/.test(f)).sort().pop();
const files = [
  ...readdirSync(join(root, "docs/trust")).filter((f) => f.endsWith(".md") && f !== "trust-status.md").map((f) => `docs/trust/${f}`),
  // Demonstration evidence (measured export and EMS round trip) with its raw numbers.
  ...(existsSync(join(root, "docs/trust/evidence")) ? readdirSync(join(root, "docs/trust/evidence")).filter((f) => /\.(md|json)$/.test(f)).map((f) => `docs/trust/evidence/${f}`) : []),
  "docs/enterprise/onboarding-plan.md", "docs/enterprise/dr-bcp.md", "docs/validation/restore-drill-runbook.md",
  "docs/enterprise/customer-sop-templates.md", "docs/enterprise/escrow-deposit.md",
  "docs/validation/validation-plan.md", "docs/validation/iq-oq-pq-protocol.md", "docs/validation/traceability-matrix.md",
  "docs/validation/change-control.md", "docs/validation/pilot-plan.md", "docs/validation/sop-outlines.md",
  ...(latestOq ? [`docs/validation/${latestOq}`] : []),
  "docs/enterprise/sla.md", "docs/enterprise/incident-response.md", "docs/enterprise/vendor-risk-assessment.md",
  "docs/enterprise/phi-handling.md", "docs/api/ingestion.md",
].filter((f) => existsSync(join(root, f)));

const commit = execSync("git rev-parse --short HEAD", { cwd: root }).toString().trim();
const dirty = execSync("git status --porcelain -- docs", { cwd: root }).toString().trim() !== "";
const zip = new JSZip();
const folder = `trust-pack-${today}`;
const manifest = [];
const add = (name, bytes) => {
  zip.file(`${folder}/${name}`, bytes);
  manifest.push({ file: name, sha256: createHash("sha256").update(bytes).digest("hex"), bytes: bytes.length });
};
for (const f of files) add(f.replace(/^docs\//, ""), readFileSync(join(root, f)));
if (iqFile) add(`validation/iq-result-${basename(iqFile)}`, readFileSync(iqFile));

zip.file(`${folder}/manifest.json`, JSON.stringify({
  title: "Trial360 OS / TMF360 evidence pack", generated: today, source_commit: commit,
  note: dirty ? "Generated from documents with uncommitted changes" : "Generated from committed documents",
  confidentiality: "Confidential. Shared under NDA. Draft documents are marked as such in their header.",
  iq_result: iqFile ? "included" : "not included: attach the latest scripts/iq-check.sql result from production",
  files: manifest,
}, null, 2));

mkdirSync(join(root, "clients/_packs"), { recursive: true });
const out = join("clients/_packs", `${folder}.zip`);
const bytes = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
writeFileSync(join(root, out), bytes);
console.log(`${out}: ${manifest.length} files, ${Math.round(bytes.length / 1024)} KB, commit ${commit}${dirty ? " (uncommitted doc changes)" : ""}`);
