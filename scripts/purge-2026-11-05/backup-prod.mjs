// Full backup of PROD before the 2026-11-05 test-data purge (owner-approved).
// Reads only. Every row of every public table, every auth account (no password hashes), every storage object.
// Usage (from the repo): node <this file> <tables.txt> <outDir>
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createClient } from "@supabase/supabase-js";

process.loadEnvFile(".env.local");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (url.includes("ikjusswwskrkjwxovgza")) throw new Error("this is DEV, expected PROD");
const svc = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const [tablesFile, out] = process.argv.slice(2);
const tables = readFileSync(tablesFile, "utf8").trim().split(",");
mkdirSync(join(out, "tables"), { recursive: true });

const summary = { taken_at: new Date().toISOString(), project: url, tables: {}, auth_users: 0, storage: {} };
for (const t of tables) {
  const all = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await svc.from(t).select("*").range(from, from + 999);
    if (error) { summary.tables[t] = `ERROR ${error.message}`; break; }
    all.push(...data);
    if (data.length < 1000) break;
  }
  if (typeof summary.tables[t] !== "string") summary.tables[t] = all.length;
  writeFileSync(join(out, "tables", `${t}.json`), JSON.stringify(all, null, 1));
}

const users = [];
for (let page = 1; ; page++) {
  const { data, error } = await svc.auth.admin.listUsers({ page, perPage: 1000 });
  if (error) throw error;
  users.push(...data.users);
  if (data.users.length < 1000) break;
}
summary.auth_users = users.length;
writeFileSync(join(out, "auth_users.json"), JSON.stringify(users, null, 1));

async function listAll(bucket, prefix = "") {
  const found = [];
  const { data, error } = await svc.storage.from(bucket).list(prefix, { limit: 1000 });
  if (error) throw error;
  for (const e of data) {
    const p = prefix ? `${prefix}/${e.name}` : e.name;
    if (e.id === null) found.push(...await listAll(bucket, p)); else found.push(p);
  }
  return found;
}
const { data: buckets } = await svc.storage.listBuckets();
for (const b of buckets) {
  const paths = await listAll(b.id);
  let ok = 0;
  for (const p of paths) {
    const { data, error } = await svc.storage.from(b.id).download(p);
    if (error) { console.log(`download failed ${b.id}/${p}: ${error.message}`); continue; }
    const dest = join(out, "storage", b.id, p);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, Buffer.from(await data.arrayBuffer()));
    ok++;
  }
  summary.storage[b.id] = { listed: paths.length, downloaded: ok };
  writeFileSync(join(out, `storage_${b.id}_paths.json`), JSON.stringify(paths, null, 1));
}

writeFileSync(join(out, "SUMMARY.json"), JSON.stringify(summary, null, 1));
const errs = Object.entries(summary.tables).filter(([, v]) => typeof v === "string");
console.log(`tables: ${tables.length} (${errs.length} errors) rows: ${Object.values(summary.tables).filter((v) => typeof v === "number").reduce((a, b) => a + b, 0)}`);
for (const [t, v] of errs) console.log(` ${t}: ${v}`);
console.log(`auth users: ${users.length}`);
console.log(`storage: ${JSON.stringify(summary.storage)}`);
