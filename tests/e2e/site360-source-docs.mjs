// Part 68a/68b: in a real browser (DEV Supabase only), a Site Coordinator opens Source documents for a study, starts
// them, adds a visit and two library assessments, ticks them on the schedule, saves, previews the draft worksheets (PDF
// download), and sees that only the PI can approve. The PI approves with the password, the worksheets download as the
// approved PDF, and the coordinator files them in the ISF (Draft record under 13.03.03). Email is off (RESEND blanked).
// Usage: node tests/e2e/site360-source-docs.mjs   (starts its own `next dev` on port 3100 with .env.dev)
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";
process.loadEnvFile(".env.dev");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!url.includes("ikjusswwskrkjwxovgza")) throw new Error("not dev");
const svc = createClient(url, process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const PORT = 3100;
const BASE = `http://localhost:${PORT}`;
const run = randomUUID().slice(0, 8);
mkdirSync("test-screenshots", { recursive: true });
const shot = (p, n) => p.screenshot({ path: `test-screenshots/e2e-p68-${n}.png`, fullPage: true });
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
const coord = { email: `e2e-p68-c-${run}@example.test`, password: `Pw-${randomUUID()}` };
const pi = { email: `e2e-p68-pi-${run}@example.test`, password: `Pw-${randomUUID()}` };
let orgId, siteId, studyId, server, browser;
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
async function signIn(page, u) {
  await page.goto(`${BASE}/site360/login`, { waitUntil: "networkidle", timeout: 180000 });
  await page.fill('input[type="email"]', u.email);
  await page.fill('input[type="password"]', u.password);
  await page.getByRole("button", { name: /sign in/i }).first().click();
  await page.waitForURL(/\/site360(\/)?$/, { timeout: 60000 }).catch(() => {});
}
async function openSourceDocs(page) {
  await page.goto(`${BASE}/site360/studies/${studyId}/sourcedocs`, { waitUntil: "networkidle", timeout: 120000 });
}
async function download(page, button) {
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), button.click()]);
  return dl.suggestedFilename();
}

try {
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-p68-${run}`, type: "Site" }]).select("id").single(), "org").data.id;
  for (const [u, role, name] of [[coord, "Site Coordinator", "Casey Coord"], [pi, "Investigator", "Dr Pat Lee"]]) {
    u.id = must(await svc.auth.admin.createUser({ email: u.email, password: u.password, email_confirm: true }), "user").data.user.id;
    userIds.push(u.id);
    must(await svc.from("user_roles").insert([{ user_id: u.id, org_id: orgId, role, email: u.email, full_name: name, is_active: true }]), "role");
  }
  siteId = must(await svc.from("sites").insert([{ org_id: orgId, site_name: `E2E Site ${run}`, site_code: "101", pi_name: "Dr Pat Lee", status: "Active" }]).select("id").single(), "site").data.id;
  studyId = must(await svc.from("studies").insert([{ org_id: orgId, study_id: `E2E-P68-${run}`, status: "Active", protocol: "P68-001" }]).select("id").single(), "study").data.id;
  must(await svc.from("site_studies").insert([{ org_id: orgId, site_id: siteId, study_id: studyId, status: "Active" }]), "site_study");
  must(await svc.from("study_members").insert([
    { org_id: orgId, study_id: studyId, user_id: coord.id, email: coord.email, full_name: "Casey Coord", role: "CRC", is_active: true },
    { org_id: orgId, study_id: studyId, user_id: pi.id, email: pi.email, full_name: "Dr Pat Lee", role: "PI", is_active: true }]), "members");

  await startServer();
  // The study's ISF is started through the ISF API (as the ISF page does), so filing has its placeholder.
  const anon = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  const token = (await anon.auth.signInWithPassword({ email: coord.email, password: coord.password })).data.session.access_token;
  const isf = await fetch(`${BASE}/api/v1/isf/index`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ site_id: siteId, study_id: studyId }) });
  if (!isf.ok) throw new Error(`ISF start ${isf.status}: ${await isf.text()}`);

  browser = await chromium.launch({ channel: "chrome" });
  const errors = [];
  const newPage = async () => {
    const ctx = await browser.newContext({ viewport: { width: 1500, height: 900 }, acceptDownloads: true });
    const p = await ctx.newPage();
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("dialog", (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });
    return p;
  };

  // 1. Coordinator: empty state, start.
  const page = await newPage();
  await signIn(page, coord);
  await openSourceDocs(page);
  await page.getByText("No source documents for this study yet").waitFor({ timeout: 90000 });
  check(true, "the Source documents page shows the start card");
  check(await page.getByText("What happens next:").first().isVisible(), "'What happens next' is shown before starting");
  await page.getByLabel("Name").fill("Source documents P68");
  await page.getByRole("button", { name: "Start source documents" }).click();
  await page.getByText("No visits or assessments yet.").waitFor({ timeout: 60000 });
  check(true, "an empty draft is started");
  await shot(page, "1-started");

  // 2. Build: two library assessments, one visit, tick both, save.
  await page.getByRole("tab", { name: "Assessments and fields" }).click();
  for (const name of ["Informed consent", "Vital signs"]) {
    await page.getByLabel("Assessment from the library").selectOption(name);
    await page.getByRole("button", { name: "Add from library" }).click();
  }
  await page.getByRole("tab", { name: "Schedule" }).click();
  await page.getByRole("button", { name: "Visit", exact: true }).click();
  const vd = page.getByRole("dialog");
  await vd.getByLabel("Code").fill("SCR");
  await vd.getByLabel("Name").fill("Screening");
  await vd.getByLabel("Study day").fill("-14");
  await vd.getByLabel("Days before").fill("14");
  await vd.getByRole("button", { name: "Add visit" }).click();
  await page.getByLabel("Informed consent at SCR").check();
  await page.getByLabel("Vital signs at SCR").check();
  check(await page.getByRole("button", { name: "Approve (PI)" }).count() === 0, "the coordinator has no Approve button");
  await page.getByRole("button", { name: "Save draft" }).click();
  await page.getByRole("button", { name: "Saved" }).waitFor({ timeout: 30000 });
  check(true, "the draft is saved");
  const { data: saved } = await svc.from("visit_plan_versions").select("id, status, content, updated_by_email").eq("org_id", orgId).single();
  check(saved?.content?.visits?.[0]?.assessments?.length === 2 && saved.updated_by_email === coord.email, "the saved draft has the visit with 2 assessments and the server-set editor");
  await shot(page, "2-built");

  // 3. Draft preview downloads with -DRAFT in the name.
  const draftName = await download(page, page.getByRole("button", { name: "Preview worksheets" }));
  check(/DRAFT/i.test(draftName) && draftName.endsWith(".pdf"), `the draft preview downloads as a DRAFT PDF (${draftName})`);

  // 4. PI approves with the password; wrong password is refused first.
  const piPage = await newPage();
  await signIn(piPage, pi);
  await openSourceDocs(piPage);
  await piPage.getByRole("button", { name: "Approve (PI)" }).waitFor({ timeout: 90000 });
  await piPage.getByRole("button", { name: "Approve (PI)" }).click();
  const ad = piPage.getByRole("dialog");
  check(await ad.getByText("I approve these source documents for use at this site").isVisible(), "the approval meaning is shown");
  check(await ad.getByRole("button", { name: "Approve", exact: true }).isDisabled(), "Approve is disabled until the password is entered");
  await ad.getByLabel("Your password").fill("wrong-password");
  await ad.getByRole("button", { name: "Approve", exact: true }).click();
  await ad.getByRole("alert").waitFor({ timeout: 30000 });
  check(true, "a wrong password is refused");
  await ad.getByLabel("Your password").fill(pi.password);
  await ad.getByRole("button", { name: "Approve", exact: true }).click();
  await piPage.getByText(/Approved .* by /).first().waitFor({ timeout: 30000 });
  check(true, "the version shows as approved by the PI");
  const { data: appr } = await svc.from("visit_plan_versions").select("status, approved_by_email").eq("id", saved.id).single();
  check(appr?.status === "approved" && appr.approved_by_email === pi.email, "the database records the PI's approval");
  await shot(piPage, "3-approved");

  // 5. Coordinator: download approved worksheets, file to the ISF.
  await openSourceDocs(page);
  await page.getByRole("button", { name: "File to ISF" }).waitFor({ timeout: 90000 });
  const finalName = await download(page, page.getByRole("button", { name: "Download worksheets" }));
  check(!/DRAFT/i.test(finalName), `the approved worksheets download without DRAFT (${finalName})`);
  await page.getByRole("button", { name: "File to ISF" }).click();
  const fd = page.getByRole("dialog");
  await fd.getByRole("button", { name: "File 1 worksheet" }).click();
  await page.getByRole("status").waitFor({ timeout: 60000 });
  const { data: filed } = await svc.from("isf_documents").select("title, status, subartifact_code").eq("site_id", siteId).eq("study_id", studyId).eq("subartifact_code", "ISF_13.03.03-05");
  check(filed?.length === 1 && filed[0].status === "Draft" && filed[0].title.includes("SCR"), "one Draft ISF record is filed under 13.03.03");
  await page.getByRole("tab", { name: "Versions and filing" }).click();
  await shot(page, "4-filed");

  // 6. Part 68c: no AI button while the switch is off; switched on (audited API), the dialog opens. No model call:
  // this study has no protocol in its ISF, so the dialog says to file it first.
  check(await page.getByRole("button", { name: "Draft with AI" }).count() === 0, "no Draft with AI button while the AI switch is off");
  const sw = await fetch(`${BASE}/api/v1/isf/ai-settings`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ site_id: siteId, source_documents: true, reason: "E2E check of the AI draft dialog" }) });
  check(sw.ok, "the coordinator switches AI drafts on through the ISF AI settings");
  await openSourceDocs(page);
  await page.getByRole("button", { name: "Draft with AI" }).click();
  const aid = page.getByRole("dialog");
  check(await aid.getByText("File the protocol in this study's ISF first").isVisible(), "the AI dialog asks for the protocol in the ISF first");
  await shot(page, "5-ai-dialog");
  await aid.getByRole("button", { name: "Close" }).last().click();

  check(errors.length === 0, `no page errors${errors.length ? `: ${errors.join(" | ")}` : ""}`);
} catch (e) {
  console.error("E2E aborted:", e);
  failures.push(String(e?.message ?? e));
} finally {
  if (browser) await browser.close();
  // Plans, versions, filings and ISF records are guarded (no delete); they stay on DEV as test evidence.
  if (orgId) await svc.from("site_studies").delete().eq("org_id", orgId);
  if (orgId) await svc.from("study_members").delete().eq("org_id", orgId);
  if (orgId) await svc.from("user_roles").delete().eq("org_id", orgId);
  for (const id of userIds) await svc.auth.admin.deleteUser(id);
  if (server) { if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(server.pid), "/T", "/F"], { shell: true }); else server.kill(); }
  console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL PASSED");
  process.exit(failures.length ? 1 : 0);
}
