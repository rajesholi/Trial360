// Restore drill file check (docs/validation/restore-drill-runbook.md). READ-ONLY: downloads a random sample of
// document files from a project and compares each file's SHA-256 with documents.file_hash.
// Usage:
//   RESTORE_URL=https://<ref>.supabase.co RESTORE_SERVICE_KEY=<service role key> [RESTORE_ORG=<org uuid>] node scripts/restore-verify-files.mjs [sample=200]
// The key is read from the environment only and never printed. Exit code 1 when any file is missing or differs.
import { createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const url = process.env.RESTORE_URL, key = process.env.RESTORE_SERVICE_KEY;
if (!url || !key) { console.error("Set RESTORE_URL and RESTORE_SERVICE_KEY"); process.exit(2); }
const sample = Number(process.argv[2] ?? 200);
const org = process.env.RESTORE_ORG;   // optional: one organisation only
const db = createClient(url, key, { auth: { persistSession: false } });

// Pick the sample from the whole table: page through ids and choose at random.
const ids = [];
for (let from = 0; ; from += 1000) {
  let q = db.from("documents").select("id").not("file_hash", "is", null).not("file_path", "is", null).is("deleted_at", null);
  if (org) q = q.eq("org_id", org);
  const { data, error } = await q.order("id").range(from, from + 999);
  if (error) throw error;
  ids.push(...data.map((d) => d.id));
  if (data.length < 1000) break;
}
const chosen = ids.sort(() => Math.random() - 0.5).slice(0, sample);
const started = Date.now();
let ok = 0;
const problems = [];
for (let i = 0; i < chosen.length; i += 8) {
  const { data: docs, error } = await db.from("documents").select("id, file_path, file_hash").in("id", chosen.slice(i, i + 8));
  if (error) throw error;
  await Promise.all(docs.map(async (d) => {
    const { data: blob, error: e } = await db.storage.from("Documents").download(d.file_path);
    if (e || !blob) { problems.push({ id: d.id, problem: "file missing" }); return; }
    const hash = createHash("sha256").update(new Uint8Array(await blob.arrayBuffer())).digest("hex");
    if (hash !== d.file_hash.toLowerCase()) problems.push({ id: d.id, problem: "hash differs" });
    else ok++;
  }));
}
console.log(JSON.stringify({ project: new URL(url).hostname, documents_with_files: ids.length, checked: chosen.length, matching: ok,
  problems: problems.length, examples: problems.slice(0, 10), seconds: (Date.now() - started) / 1000 }, null, 2));
process.exit(problems.length ? 1 : 0);
