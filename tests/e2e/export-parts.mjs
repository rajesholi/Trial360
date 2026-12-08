// End-to-end multi-part export (Fix 11; EXP-02, EXP-04): real browser, DEV Supabase only. A ZIP export split into two parts shows one
// download button per part; both parts download, are valid ZIPs, hold every file once, match manifest.json, and each
// download is audited with its part number.
// Usage: start the server with a tiny storage limit so three 80 KB files make two parts:
//   set -a; . ./.env.dev; set +a; export SUPABASE_SERVICE_ROLE_KEY="$DEV_SUPABASE_SERVICE_ROLE_KEY" STORAGE_UPLOAD_LIMIT_MB=0.2
//   npx next dev -p 3100      (or next build && next start -p 3100)
// then: node tests/e2e/export-parts.mjs
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";
import JSZip from "jszip";
import { chromium } from "playwright";
process.loadEnvFile(".env.dev");
const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3100";
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!url.includes("ikjusswwskrkjwxovgza")) throw new Error("not dev");
const svc = createClient(url, process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const run = randomUUID().slice(0, 8);
const studyCode = `E2P-${run}`;
const email = `e2e-${run}@example.test`, password = `Pw-${randomUUID()}`;
const shot = (n) => `test-screenshots/e2e-export-parts-${n}.png`;
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
const sha = (b) => createHash("sha256").update(b).digest("hex");
let orgId, userId, browser, page;
const docs = [["01.01.01", "Trial Master File Plan", "tmf-plan"], ["02.01.02", "Protocol", "protocol"], ["05.02.07", "Curriculum Vitae", "cv"]];
const files = docs.map(([, , key]) => `e2e/${run}/${key}.pdf`);
const hashes = new Set();

try {
  const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-${run}`, type: "Sponsor" }]).select("id").single(), "org").data.id;
  userId = must(await svc.auth.admin.createUser({ email, password, email_confirm: true }), "user").data.user.id;
  must(await svc.from("user_roles").insert([{ user_id: userId, org_id: orgId, role: "TMF Lead", email, full_name: "Parts Tester", is_active: true }]), "role");
  must(await svc.from("studies").insert([{ org_id: orgId, user_id: userId, study_id: studyCode, status: "Active", protocol: "E2E", phase: "Phase II", sponsor: "E2E" }]), "study");
  const base = { org_id: orgId, user_id: userId, study_id: studyCode, status: "Approved", approved_at: new Date().toISOString(), approved_by: "seed@example.test", file_type: "application/pdf" };
  for (const [i, [num, name, key]] of docs.entries()) {
    // Random bytes do not compress, so the part sizes are predictable.
    const bytes = new Uint8Array(Buffer.concat([Buffer.from("%PDF-1.4\n"), randomBytes(80 * 1024)]));
    hashes.add(sha(bytes));
    must(await svc.storage.from("Documents").upload(files[i], bytes, { contentType: "application/pdf" }), "upload");
    must(await svc.from("documents").insert([{ ...base, artifact_num: num, artifact_name: name, custom_file_name: name, file_path: files[i], file_name: `${key}.pdf`, file_hash: sha(bytes) }]), "doc");
  }

  browser = await chromium.launch({ channel: "chrome" });
  page = await (await browser.newContext({ viewport: { width: 1500, height: 1000 }, acceptDownloads: true })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });
  await page.goto(`${BASE}/platform`, { waitUntil: "networkidle", timeout: 120000 });
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', password);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.getByRole("button", { name: "Reports & exports" }).click();
  await page.getByText(`Reports & exports · ${studyCode}`).waitFor({ timeout: 60000 });
  check(await page.getByText(/A large study arrives as several ZIP parts/).isVisible(), "'What happens next' explains multi-part packages");

  await page.getByRole("button", { name: /Start export/ }).click();
  await page.getByText("Ready", { exact: true }).waitFor({ timeout: 120000 });
  // No ^ anchor: the Tabler icon glyph is part of the button's accessible name.
  const partButtons = page.getByRole("button", { name: /Part \d+ of \d+$/ });
  const count = await partButtons.count();
  if (count < 2) throw new Error(`expected a multi-part export, got ${count} part buttons: start the server with STORAGE_UPLOAD_LIMIT_MB=0.2`);
  check(count === 2, `one download button per part (${count})`);
  check(await page.getByText(/3 files · .* in 2 parts/).isVisible(), "job line shows 3 files in 2 parts");
  await page.screenshot({ path: shot("1-panel"), fullPage: true });

  const zips = [];
  for (let n = 1; n <= count; n++) {
    const dl = page.waitForEvent("download");
    await page.getByRole("button", { name: `Part ${n} of ${count}` }).click();
    const d = await dl;
    check(d.suggestedFilename().endsWith(`-part${n}of${count}.zip`), `part ${n} file name says part ${n} of ${count}`);
    zips.push(await JSZip.loadAsync(await readFile(await d.path())));
  }

  const pdfs = [];
  for (const z of zips) for (const n of Object.keys(z.files).filter((x) => x.endsWith(".pdf"))) pdfs.push(sha(await z.file(n).async("uint8array")));
  check(pdfs.length === 3 && new Set(pdfs).size === 3 && pdfs.every((h) => hashes.has(h)), "every file is in exactly one part, byte-identical");
  const last = zips[zips.length - 1];
  check(!zips[0].file(`${studyCode}/manifest.json`) && !!zips[0].file(`${studyCode}/manifest-part-1.json`), "part 1 has its own manifest, not the full one");
  const manifestFile = last.file(`${studyCode}/manifest.json`);
  check(!!manifestFile && !!last.file(`${studyCode}/metadata.xlsx`), "last part holds manifest.json and metadata.xlsx");
  if (manifestFile) {
    const manifest = JSON.parse(await manifestFile.async("string"));
    let ok = manifest.files.length === 3;
    for (const f of manifest.files) ok = ok && sha(await zips[f.part - 1].file(f.path).async("uint8array")) === f.sha256;
    check(ok, "manifest.json lists 3 files, each matching its part");
    check(manifest.parts?.count === 2, "manifest.json records 2 parts");
  }

  const { data: audit } = await svc.from("audit_trail").select("new_value").eq("org_id", orgId).eq("action", "Export downloaded");
  const parts = (audit ?? []).map((a) => /part (\d+) of 2/.exec(a.new_value)?.[1]).filter(Boolean).sort();
  check(JSON.stringify(parts) === JSON.stringify(["1", "2"]), "each part download audited with its part number");
  check(errors.length === 0, `no page errors ${JSON.stringify(errors)}`);
} catch (e) {
  failures.push(e.message.split("\n")[0]);
  console.log(`FAIL ${e.message}`);
  if (page) await page.screenshot({ path: shot("error") }).catch(() => {});
} finally {
  if (browser) await browser.close().catch(() => {});
  await svc.storage.from("Documents").remove(files).catch(() => {});
  if (orgId) {
    const { data: parts } = await svc.from("export_job_parts").select("file_path").eq("org_id", orgId);
    const paths = (parts ?? []).map((p) => p.file_path).filter(Boolean);
    if (paths.length) await svc.storage.from("exports").remove(paths);
    await svc.from("export_jobs").delete().eq("org_id", orgId);   // part rows go with their job
    await svc.from("documents").delete().eq("org_id", orgId);
    for (const t of ["tmf_config", "qc_reasons", "studies"]) await svc.from(t).delete().eq("org_id", orgId);
  }
  if (userId) await svc.from("user_roles").update({ is_active: false }).eq("user_id", userId);
  console.log("cleaned up");
  if (failures.length) { console.log(`\n${failures.length} FAILED`); process.exitCode = 1; } else console.log("\nALL PASSED");
}
