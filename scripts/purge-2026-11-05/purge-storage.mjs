// Test-data purge, PROD, 2026-11-05 (docs/purge-record-2026-11-05.md), step 2 of 2: stored files.
// Removes every object in every bucket except files under the kept organisation's folder (Bridge).
// All files were backed up first (Desktop\trial360-prod-backup-2026-11-05\storage).
// Usage: node scripts/purge-2026-11-05/purge-storage.mjs [--dry-run]
import { createClient } from "@supabase/supabase-js";

process.loadEnvFile(".env.local");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (url.includes("ikjusswwskrkjwxovgza")) throw new Error("this is DEV, expected PROD");
const svc = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const KEEP_PREFIX = "426821b8-d8bd-445a-b54d-f197e0e36db7/"; // Bridge
const dryRun = process.argv.includes("--dry-run");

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

const { data: buckets, error } = await svc.storage.listBuckets();
if (error) throw error;
for (const b of buckets) {
  const paths = await listAll(b.id);
  const remove = paths.filter((p) => !p.startsWith(KEEP_PREFIX));
  const kept = paths.length - remove.length;
  if (!dryRun) {
    for (let i = 0; i < remove.length; i += 100) {
      const { error: e } = await svc.storage.from(b.id).remove(remove.slice(i, i + 100));
      if (e) throw new Error(`${b.id}: ${e.message}`);
    }
  }
  console.log(`${b.id}: ${paths.length} files, ${dryRun ? "would remove" : "removed"} ${remove.length}, kept ${kept}`);
}
