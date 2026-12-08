// Part 32 (D132): checks the due-diligence question bank against the repo and the traceability matrix, and writes
// docs/trust/trust-status.md. Exits 1 when any answer claims more than the evidence supports.
// Usage: node scripts/trust-check.mjs        (run node scripts/traceability.mjs first after code changes)
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { csvRecords } from "../lib/csv.ts";
import { checkBank, trustStatusMarkdown } from "../lib/trust.ts";

const root = new URL("..", import.meta.url).pathname.replace(/^\/(\w:)/, "$1");
const read = (p) => readFileSync(join(root, p), "utf8");

const rows = csvRecords(read("docs/trust/question-bank.csv")).records;
const requirementStatus = new Map(csvRecords(read("docs/validation/traceability-matrix.csv")).records.map((r) => [r.id, r.status]));
const clientsDir = join(root, "clients");
const clientNames = existsSync(clientsDir)
  ? readdirSync(clientsDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)
  : [];
const today = new Date().toISOString().slice(0, 10);

const findings = checkBank(rows, { requirementStatus, exists: (p) => existsSync(join(root, p)), today, clientNames });
writeFileSync(join(root, "docs/trust/trust-status.md"), trustStatusMarkdown(rows, findings, today));

const errors = findings.filter((f) => f.level === "error");
for (const f of findings) console.log(`${f.level === "error" ? "ERROR" : "warn "} ${f.id}: ${f.message}`);
console.log(`${rows.length} questions, ${errors.length} errors, ${findings.length - errors.length} warnings → docs/trust/trust-status.md`);
process.exit(errors.length ? 1 : 0);
