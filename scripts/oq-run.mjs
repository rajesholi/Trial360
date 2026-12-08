// Operational qualification (OQ) run: executes the automated unit and integration suites (DEV only)
// and writes a dated OQ report: every test with its result, grouped by file, with the requirement IDs
// each file verifies (from the traceability matrix). End-to-end scripts are listed for manual/CI runs.
// Usage: node scripts/oq-run.mjs   → docs/validation/oq-report-YYYY-MM-DD.md
//        node scripts/oq-run.mjs --set participant360   → only the Participant360 test files, report in docs/participant360/validation/
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { tmpdir } from "node:os";

// Upper-case the Windows drive letter: launched from Git Bash the path starts "c:", and a cwd whose casing
// differs from node_modules' resolved path makes vitest load twice ("failed to find the runner", 0 tests).
const root = new URL("..", import.meta.url).pathname.replace(/^\/(\w):/, (_, d) => `${d.toUpperCase()}:`);
const today = new Date().toISOString().slice(0, 10);
const SET = process.argv.includes("--set") ? process.argv[process.argv.indexOf("--set") + 1] : "tmf360";
if (!["tmf360", "participant360"].includes(SET)) throw new Error(`Unknown set ${SET}`);
const DIR = SET === "participant360" ? "docs/participant360/validation" : "docs/validation";
// Participant360's files: p360-*, the portal sign-in and Site360 participant status (Site360 owns the register, D03).
const P360_FILE = /^(p360[^/]*|portal-sign-in|site360-participant-status)\.test\.ts$/;
const filters = SET === "participant360"
  ? ["unit", "integration"].flatMap((d) => readdirSync(join(root, "tests", d)).filter((f) => P360_FILE.test(f)).map((f) => `tests/${d}/${f}`))
  : [];
const started = new Date();
// One vitest call per project: vitest 5.0.3 refuses to run "unit" and "integration" together ("different
// 'maxWorkers' but same 'sequence.groupOrder'"), and then reports 0 tests. The two JSON results are merged.
const parts = ["unit", "integration"].map((project) => {
  const out = join(tmpdir(), `oq-${project}-${Date.now()}.json`);
  const mine = filters.filter((f) => f.startsWith(`tests/${project}/`));
  if (SET !== "tmf360" && !mine.length) return null;
  spawnSync(process.execPath, [join(root, "node_modules/vitest/vitest.mjs"), "run", "--project", project, "--reporter=default", "--reporter=json", `--outputFile.json=${out}`, ...mine], { cwd: root, stdio: "inherit", env: process.env });
  if (!existsSync(out)) { console.error(`No test results were produced for ${project}`); process.exit(1); }
  return JSON.parse(readFileSync(out, "utf8"));
}).filter(Boolean);
const sum = (k) => parts.reduce((n, p) => n + (p[k] ?? 0), 0);
const res = {
  numTotalTestSuites: sum("numTotalTestSuites"), numTotalTests: sum("numTotalTests"), numPassedTests: sum("numPassedTests"),
  numFailedTests: sum("numFailedTests"), numPendingTests: sum("numPendingTests"),
  success: parts.length > 0 && parts.every((p) => p.success && p.numTotalTests > 0), testResults: parts.flatMap((p) => p.testResults),
};

const matrix = existsSync(join(root, `${DIR}/traceability-matrix.csv`))
  ? readFileSync(join(root, `${DIR}/traceability-matrix.csv`), "utf8").trim().split(/\r?\n/).slice(1).map((l) => l.match(/"((?:[^"]|"")*)"/g).map((c) => c.slice(1, -1)))
  : [];
const idsFor = (file) => matrix.filter((cols) => (cols[6] ?? "").split(" ").includes(file)).map((cols) => cols[0]);

const files = res.testResults.map((f) => ({
  file: relative(root, f.name).replace(/\\/g, "/"),
  status: f.status,
  tests: f.assertionResults.map((a) => ({ title: [...a.ancestorTitles, a.title].join(" › "), status: a.status, ms: Math.round(a.duration ?? 0) })),
}));
const e2e = readdirSync(join(root, "tests/e2e")).filter((f) => f.endsWith(".mjs") && !f.startsWith("_") && (SET === "tmf360" || /^(p360|site360-participant)/.test(f)));
const verdict = res.numFailedTests === 0 && res.success ? "PASS" : "FAIL";

const md = [
  `# ${SET === "participant360" ? "Participant360 OQ report" : "OQ report"} · ${today}`,
  ``,
  `| Item | Value |`, `|---|---|`,
  `| Result | **${verdict}** |`,
  `| Started (UTC) | ${started.toISOString()} |`,
  `| Test files | ${res.numTotalTestSuites} suites in ${files.length} files |`,
  `| Tests | ${res.numTotalTests} total · ${res.numPassedTests} passed · ${res.numFailedTests} failed · ${res.numPendingTests} skipped |`,
  `| Environment | Unit tests (local) and integration tests against the DEV Supabase project (ikjusswwskrkjwxovgza) |`,
  `| Code version | ${spawnSync("git", ["rev-parse", "--short", "HEAD"], { cwd: root }).stdout?.toString().trim()} |`,
  ``,
  `Executed by: ____________________  Reviewed by (QA): ____________________  Date: __________`,
  ``,
  `## Results by file`,
  ...files.flatMap((f) => [
    ``, `### ${f.file} — ${f.status === "passed" ? "PASS" : "FAIL"}`,
    idsFor(f.file).length ? `Requirements: ${idsFor(f.file).join(", ")}` : `Requirements: (none cited)`,
    ``, `| Test | Result | ms |`, `|---|---|---|`,
    ...f.tests.map((t) => `| ${t.title.replace(/\|/g, "/")} | ${t.status} | ${t.ms} |`),
  ]),
  ``,
  `## End-to-end scripts (run against \`next dev -p 3100\` with .env.dev; record results separately)`,
  ...e2e.map((f) => `- [ ] tests/e2e/${f}`),
  ``,
].join("\n");
const file = join(root, `${DIR}/oq-report-${today}.md`);
writeFileSync(file, md);
console.log(`OQ ${verdict}: ${res.numPassedTests}/${res.numTotalTests} tests passed → ${relative(root, file)}`);
process.exit(verdict === "PASS" ? 0 : 1);
