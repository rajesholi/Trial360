// Part 53: Reports tab in a real browser (DEV Supabase only). An Investigator opens Reports, sees the KPI cards,
// downloads the study CSV and a certified copy, and the checksum shown on screen matches the downloaded bytes.
// Both downloads appear under Recent exports and in the audit trail. Part 53b: once the study's ISF is started, the
// certified copy is filed into it as a Draft record with the same checksum.
// Usage: node tests/e2e/p360-reports.mjs   (starts its own `next dev` on port 3100 with .env.dev)
// Requirements (Participant360 URS, docs/participant360/validation/requirements.csv): PTP-37, PTP-38, PTP-39, PTP-40
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import JSZip from "jszip";
import { chromium } from "playwright";
process.loadEnvFile(".env.dev");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!url.includes("ikjusswwskrkjwxovgza")) throw new Error("not dev");
const svc = createClient(url, process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const PORT = 3100;
const BASE = `http://localhost:${PORT}`;
const run = randomUUID().slice(0, 8);
mkdirSync("test-screenshots", { recursive: true });
const shot = (p, n) => p.screenshot({ path: `test-screenshots/e2e-p53-${n}.png`, fullPage: true });
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
const waited = (loc, ms = 30000) => loc.waitFor({ timeout: ms }).then(() => true, () => false);
const sha = (b) => createHash("sha256").update(b).digest("hex");
const inv = { email: `e2e-p53-pi-${run}@example.test`, password: `Pw-${randomUUID()}` };
const hours = (h) => new Date(Date.now() + h * 3600000).toISOString();
const code = `R-${run}`;
let orgId, siteId, studyId, participantId, instrumentId, versionId, server, browser;
const userIds = [];

function startServer() {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, SUPABASE_SERVICE_ROLE_KEY: process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, PORT: String(PORT), RESEND_API_KEY: "" };
    server = spawn("npx", ["next", "dev", "-p", String(PORT)], { env, shell: true });
    const timer = setTimeout(() => reject(new Error("server start timeout")), 180000);
    server.stdout.on("data", (d) => { if (/Ready|ready in|Local:/i.test(String(d))) { clearTimeout(timer); resolve(); } });
    server.stderr.on("data", (d) => process.stderr.write(String(d).slice(0, 300)));
  });
}

/** Clicks a download button and returns the saved bytes plus the checksum the page shows. */
async function download(page, button) {
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), button.click()]);
  const bytes = readFileSync(await dl.path());
  const shown = page.getByTestId("download-sha");
  await shown.waitFor({ timeout: 30000 });
  return { bytes, name: dl.suggestedFilename(), shown: (await shown.innerText()).replace("SHA-256", "").trim() };
}

try {
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-p53-${run}`, type: "Site" }]).select("id").single(), "org").data.id;
  inv.id = must(await svc.auth.admin.createUser({ email: inv.email, password: inv.password, email_confirm: true }), "user").data.user.id;
  userIds.push(inv.id);
  must(await svc.from("user_roles").insert([{ user_id: inv.id, org_id: orgId, role: "Investigator", email: inv.email, full_name: "Dr Pat Lee", is_active: true }]), "role");
  studyId = must(await svc.from("studies").insert([{ org_id: orgId, user_id: inv.id, study_id: `P53-${run}`, status: "Active", protocol: "P53 E2E", phase: "Phase II", sponsor: "E2E" }]).select("id").single(), "study").data.id;
  siteId = must(await svc.from("sites").insert([{ org_id: orgId, site_name: `E2E Site ${run}`, site_code: "101", pi_name: "Dr Pat Lee", status: "Active" }]).select("id").single(), "site").data.id;
  must(await svc.from("site_studies").insert([{ site_id: siteId, study_id: studyId, org_id: orgId, status: "Active" }]), "site study");
  must(await svc.from("study_members").insert([{ org_id: orgId, study_id: studyId, user_id: inv.id, email: inv.email, role: "Investigator", is_active: true }]), "member");
  participantId = must(await svc.from("participants").insert([{ org_id: orgId, study_id: studyId, site_id: siteId, participant_code: code,
    full_name: "Rae Report", email: `e2e-p53-p-${run}@example.test`, status: "enrolled", enrolled_at: hours(-72) }]).select("id").single(), "participant").data.id;
  instrumentId = must(await svc.from("instruments").insert([{ org_id: orgId, name: `Daily diary ${run}` }]).select("id").single(), "instrument").data.id;
  versionId = must(await svc.from("instrument_versions").insert([{ instrument_id: instrumentId, version_label: "1" }]).select("id").single(), "version").data.id;
  must(await svc.rpc("p360_apply_questionnaire", { p_version: versionId, p_q: { resourceType: "Questionnaire", item: [
    { linkId: "pain", type: "integer", required: true, text: "Pain today (0 to 10)" }] } }), "questionnaire");
  must(await svc.from("instrument_versions").update({ status: "published", published_at: hours(-70) }).eq("id", versionId), "publish");
  // One completed window and one missed window.
  const done = must(await svc.from("participant_activities").insert([{ participant_id: participantId, study_id: studyId, instrument_version_id: versionId,
    activity_type: "diary", status: "completed", window_start: hours(-50), window_end: hours(-44), completed_at: hours(-49) }]).select("id").single(), "window 1").data.id;
  must(await svc.from("participant_responses").insert([{ participant_id: participantId, activity_id: done, instrument_version_id: versionId,
    payload: { pain: 4 }, entered_at_device: hours(-49), received_at_server: hours(-49) }]), "response");
  must(await svc.from("participant_activities").insert([{ participant_id: participantId, study_id: studyId, instrument_version_id: versionId,
    activity_type: "diary", status: "missing", window_start: hours(-26), window_end: hours(-20), missing_at: hours(-19) }]), "window 2");

  await startServer();
  browser = await chromium.launch({ channel: "chrome" });
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 950 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });

  await page.goto(`${BASE}/site360/login`, { waitUntil: "networkidle", timeout: 180000 });
  await page.fill('input[type="email"]', inv.email);
  await page.fill('input[type="password"]', inv.password);
  await page.getByRole("button", { name: /sign in/i }).first().click();
  await page.waitForURL(/\/site360(\/)?$/, { timeout: 60000 }).catch(() => {});
  await page.goto(`${BASE}/site360/participant360/reports`, { waitUntil: "networkidle", timeout: 120000 });

  // 1. KPI cards.
  const completion = page.getByTestId("kpi-completion");
  check(await waited(completion, 60000), "KPI cards load");
  check((await completion.innerText()).includes("50%"), `completion shows 1 of 2 windows: ${(await completion.innerText()).replace(/\s+/g, " ")}`);
  for (const id of ["followup", "alerts", "nosync", "corrections", "reminders"]) check(await page.getByTestId(`kpi-${id}`).isVisible(), `KPI card ${id}`);
  check(await page.getByText(/What happens next:/).first().isVisible(), "export explains what happens next");
  await shot(page, "1-reports");

  // 2. Study CSV: checksum on screen matches the file; codes only.
  const csv = await download(page, page.getByRole("button", { name: "Download study CSV" }));
  check(csv.name.endsWith(".csv") && csv.name.includes(`P53-${run}`), `study CSV name: ${csv.name}`);
  check(csv.shown === sha(csv.bytes), "study CSV checksum on screen matches the file");
  const text = csv.bytes.toString("utf8");
  check(text.includes(code) && !text.includes("Rae Report") && !text.includes(`e2e-p53-p-${run}`), "study CSV has the code and no name or email");

  // 3. Certified copy: checksum matches; manifest checksums match the files inside.
  const row = page.getByTestId(`copy-${code}`);
  check(await waited(row), "participant listed for certified copies");
  const copy = await download(page, row.getByRole("button", { name: "Download certified copy" }));
  check(copy.name.endsWith(".zip") && copy.name.includes(code), `certified copy name: ${copy.name}`);
  check(copy.shown === sha(copy.bytes), "certified copy checksum on screen matches the ZIP");
  const zip = await JSZip.loadAsync(copy.bytes);
  const manifest = JSON.parse(await zip.file("manifest.json").async("string"));
  let allMatch = true;
  for (const f of manifest.files) { const b = await zip.file(f.file).async("uint8array"); if (sha(b) !== f.sha256) allMatch = false; }
  check(allMatch && manifest.files.length >= 9, `every file in the ZIP matches its manifest checksum (${manifest.files.length} files)`);
  check(manifest.audit_chain_valid === true, "manifest says the audit chain is intact");
  await shot(page, "2-after-downloads");

  // 4. Recent exports and audit trail.
  check(await waited(page.getByTestId("export-row").nth(1)), "both downloads listed under Recent exports");
  check(await page.getByText(copy.shown).first().isVisible(), "the certified copy checksum appears in Recent exports");
  const audit = must(await svc.from("p360_audit_trail").select("action").eq("org_id", orgId), "audit").data.map((a) => a.action);
  check(audit.includes("Study data exported") && audit.includes("Certified copy generated"), `audit trail: ${audit.join(", ")}`);
  // 5. Part 53b: file the certified copy into the ISF.
  const row2 = page.getByTestId(`copy-${code}`);
  await row2.getByRole("button", { name: "File into ISF" }).click();
  let dlg = page.getByRole("dialog", { name: "File into the ISF" });
  check(await waited(dlg.getByText(/has not been started/)), "explains the ISF has not been started yet");
  await dlg.getByRole("button", { name: "Close" }).last().click();
  const anon = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  const { data: sess } = must(await anon.auth.signInWithPassword({ email: inv.email, password: inv.password }), "sign in");
  const started = await fetch(`${BASE}/api/v1/isf/index`, { method: "POST", headers: { Authorization: `Bearer ${sess.session.access_token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ site_id: siteId, study_id: studyId }) });
  check(started.ok, `ISF started for the study (${started.status})`);
  await row2.getByRole("button", { name: "File into ISF" }).click();
  dlg = page.getByRole("dialog", { name: "File into the ISF" });
  const sel = dlg.getByLabel("ISF placeholder");
  check(await waited(sel), "placeholder list loads");
  check((await sel.locator("option:checked").innerText()).includes("ISF_13.03.03-01 · Data Extract (suggested)"), "Data Extract is suggested");
  check(await dlg.getByText(/What happens next: the copy is filed as a Draft record/).isVisible(), "dialog explains what happens next");
  await shot(page, "3-file-isf");
  await dlg.getByRole("button", { name: "File certified copy" }).click();
  check(await waited(page.getByText(/filed into the ISF under ISF_13.03.03-01 as a Draft record/)), "filed notice shown");
  const filedSha = (await page.getByTestId("download-sha").innerText()).replace("SHA-256", "").trim();
  const { data: isfDoc } = await svc.from("isf_documents").select("status, file_hash, subartifact_code").eq("study_id", studyId).eq("site_id", siteId).single();
  check(isfDoc?.status === "Draft" && isfDoc?.file_hash === filedSha && isfDoc?.subartifact_code === "ISF_13.03.03-01", `ISF record is Draft with the shown checksum: ${JSON.stringify(isfDoc)}`);
  check(await waited(page.getByText(`Filed to ISF · ${code}`)), "filing listed under Recent exports");
  await shot(page, "4-filed");
  check(errors.length === 0, `no page errors${errors.length ? `: ${errors.join(" | ")}` : ""}`);
} catch (e) {
  console.error("E2E aborted:", e);
  failures.push(String(e?.message ?? e));
} finally {
  if (browser) await browser.close();
  if (siteId) {
    const { data: rc } = await svc.from("isf_upload_receipts").select("path").eq("site_id", siteId);
    if (rc?.length) await svc.storage.from("isf-documents").remove(rc.map((r) => r.path));
  }
  if (participantId) {
    for (const t of ["participant_notifications", "p360_audit_trail", "participant_responses", "participant_activities"]) await svc.from(t).delete().eq("participant_id", participantId);
    await svc.from("participants").delete().eq("id", participantId);
  }
  if (studyId) await svc.from("study_members").delete().eq("study_id", studyId);
  if (versionId) { await svc.from("instrument_items").delete().eq("instrument_version_id", versionId); await svc.from("instrument_versions").delete().eq("id", versionId); }
  if (instrumentId) await svc.from("instruments").delete().eq("id", instrumentId);
  if (siteId) { await svc.from("site_studies").delete().eq("site_id", siteId); await svc.from("sites").delete().eq("id", siteId); }
  if (studyId) await svc.from("studies").delete().eq("id", studyId);
  if (orgId) { await svc.from("p360_audit_trail").delete().eq("org_id", orgId); await svc.from("user_roles").delete().eq("org_id", orgId); }
  for (const id of userIds) await svc.auth.admin.deleteUser(id);
  if (orgId) await svc.from("organizations").delete().eq("id", orgId);
  if (server) { if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(server.pid), "/T", "/F"], { shell: true }); else server.kill(); }
  console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL PASSED");
  process.exit(failures.length ? 1 : 0);
}
