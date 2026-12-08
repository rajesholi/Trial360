// Part 32c (D134): draft response to a client's due-diligence questionnaire(s) from the question bank.
// Usage: node scripts/trust-response.mjs clients/<client>
// Reads every clients/<client>/mapping-<name>.csv (columns ref, question, dd) and writes response-<name>.md beside it.
// The draft is reviewed by the owner before anything is sent.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { csvRecords } from "../lib/csv.ts";
import { buildResponse } from "../lib/trust.ts";

const root = new URL("..", import.meta.url).pathname.replace(/^\/(\w:)/, "$1");
const dir = process.argv[2];
if (!dir) { console.error("Usage: node scripts/trust-response.mjs clients/<client>"); process.exit(2); }

const bank = new Map(csvRecords(readFileSync(join(root, "docs/trust/question-bank.csv"), "utf8")).records.map((r) => [r.id, r]));
const today = new Date().toISOString().slice(0, 10);
const client = basename(dir);
let failed = false;

for (const file of readdirSync(join(root, dir)).filter((f) => /^mapping-.+\.csv$/.test(f))) {
  const name = file.replace(/^mapping-|\.csv$/g, "");
  const mapping = csvRecords(readFileSync(join(root, dir, file), "utf8")).records;
  const { markdown, unknown } = buildResponse(`${client} — ${name}`, mapping, bank, today);
  const out = join(dir, `response-${name}.md`);
  writeFileSync(join(root, out), markdown);
  console.log(`${out}: ${mapping.length} questions`);
  for (const u of unknown) { console.error(`  unknown bank id ${u}`); failed = true; }
}
process.exit(failed ? 1 : 0);
