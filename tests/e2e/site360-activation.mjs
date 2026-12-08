// Part 70 (docs/part70-plan.md): Site Activation in a real browser (DEV Supabase only). A coordinator adds the
// standard checklist, marks an item done with initials (pre-filled from their name), reopens it with a reason, marks
// one not applicable and restores it, edits a description with a reason and adds an item. An Auditor can view only.
// Usage: node tests/e2e/site360-activation.mjs   (starts its own `next dev` on port 3100 with .env.dev)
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
const shot = (p, n) => p.screenshot({ path: `test-screenshots/e2e-p70-${n}.png`, fullPage: true });
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
const coord = { email: `e2e-p70-c-${run}@example.test`, password: `Pw-${randomUUID()}` };
const aud = { email: `e2e-p70-a-${run}@example.test`, password: `Pw-${randomUUID()}` };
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
async function makeUser(u, role, name) {
  u.id = must(await svc.auth.admin.createUser({ email: u.email, password: u.password, email_confirm: true }), "user").data.user.id;
  userIds.push(u.id);
  must(await svc.from("user_roles").insert([{ user_id: u.id, org_id: orgId, role, email: u.email, full_name: name, is_active: true }]), "role");
}
async function signIn(page, u) {
  await page.goto(`${BASE}/site360/login`, { waitUntil: "networkidle", timeout: 180000 });
  await page.fill('input[type="email"]', u.email);
  await page.fill('input[type="password"]', u.password);
  await page.getByRole("button", { name: /sign in/i }).first().click();
  await page.waitForURL(/\/site360(\/)?$/, { timeout: 60000 }).catch(() => {});
}
async function openActivation(page) {
  await page.goto(`${BASE}/site360/studies/${studyId}/activation`, { waitUntil: "networkidle", timeout: 120000 });
  await page.getByRole("heading", { name: "Site Activation" }).waitFor({ timeout: 90000 });
}
const rowOf = (page, text) => page.getByRole("region", { name: "Checklist" }).locator("tbody tr", { hasText: text });
const IRB = "IRB/IEC Approval Letter";
const CV = "Curriculum vitae (CV) of PI and Sub-Investigators";

try {
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-p70-${run}`, type: "Site" }]).select("id").single(), "org").data.id;
  await makeUser(coord, "Site Coordinator", "Casey Coord");
  await makeUser(aud, "Auditor", "Alex Auditor");
  studyId = must(await svc.from("studies").insert([{ org_id: orgId, user_id: coord.id, study_id: `P70-${run}`, status: "Active", protocol: "P70 E2E", phase: "Phase II", sponsor: "E2E" }]).select("id").single(), "study").data.id;
  siteId = must(await svc.from("sites").insert([{ org_id: orgId, site_name: `E2E Site ${run}`, site_code: "101", status: "Active" }]).select("id").single(), "site").data.id;
  must(await svc.from("site_studies").insert([{ site_id: siteId, study_id: studyId, org_id: orgId, status: "Active" }]), "site study");

  await startServer();
  browser = await chromium.launch({ channel: "chrome" });
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });

  // An Auditor opening the empty page adds nothing.
  await signIn(page, aud);
  await openActivation(page);
  await page.getByText("No checklist items yet.").waitFor({ timeout: 60000 });
  check(await page.getByRole("button", { name: "Add the standard checklist" }).count() === 0, "Auditor: no button to set up the checklist");
  check((await svc.from("site_activation_items").select("id").eq("study_id", studyId)).data.length === 0, "opening the page adds nothing");

  await ctx.clearCookies();
  await page.evaluate(() => localStorage.clear());
  await signIn(page, coord);
  await openActivation(page);
  await page.getByRole("button", { name: "Add the standard checklist" }).click();
  await page.getByRole("status").filter({ hasText: "Standard checklist added." }).waitFor({ timeout: 30000 });
  check(await page.getByRole("region", { name: "Checklist" }).locator("tbody tr").count() === 11, "11 standard items, in order");
  check(/0 of 11/.test(await page.getByText("0 of 11").innerText()), "progress shows 0 of 11");

  // Mark done: initials pre-filled from the user's name.
  await rowOf(page, IRB).getByRole("button", { name: /^Mark done/ }).click();
  let dlg = page.getByRole("dialog", { name: "Mark item done" });
  check(await dlg.locator("#ss-i").inputValue() === "CC", "initials pre-filled from Casey Coord");
  await dlg.locator("#ss-c").fill("Filed in the ISF");
  await dlg.getByRole("button", { name: "Mark item done" }).click();
  await page.getByRole("status").filter({ hasText: "Item marked done." }).waitFor({ timeout: 30000 });
  check(/Done .* by e2e-p70-c-/.test(await rowOf(page, IRB).innerText()), "the done item shows who and when");
  await page.getByText("1 of 11").waitFor({ timeout: 10000 });

  // Reopen needs a reason.
  await rowOf(page, IRB).getByRole("button", { name: /^Reopen/ }).click();
  dlg = page.getByRole("dialog", { name: "Reopen item" });
  check(await dlg.getByRole("button", { name: "Reopen item" }).isDisabled(), "reopen needs a reason");
  await dlg.locator("#ss-r").fill("Approval letter version was wrong");
  await dlg.getByRole("button", { name: "Reopen item" }).click();
  await page.getByRole("status").filter({ hasText: "Item reopened." }).waitFor({ timeout: 30000 });

  // Not applicable, then restore.
  await rowOf(page, CV).getByRole("button", { name: /^Not applicable/ }).click();
  dlg = page.getByRole("dialog", { name: "Mark not applicable" });
  await dlg.locator("#ss-r").fill("Sponsor collects CVs directly");
  await dlg.getByRole("button", { name: "Mark not applicable" }).click();
  await rowOf(page, CV).getByText("Not applicable: Sponsor collects CVs directly").waitFor({ timeout: 30000 });
  await page.getByText("0 of 10").waitFor({ timeout: 10000 });
  check(true, "not applicable items are not counted");
  await rowOf(page, CV).getByRole("button", { name: /^Restore/ }).click();
  dlg = page.getByRole("dialog", { name: "Restore item" });
  await dlg.locator("#ss-r").fill("Sponsor changed its mind");
  await dlg.getByRole("button", { name: "Restore item" }).click();
  await page.getByRole("status").filter({ hasText: "Item restored." }).waitFor({ timeout: 30000 });

  // Edit a description (needs a reason) and add an item.
  await rowOf(page, IRB).getByRole("button", { name: /^Edit/ }).click();
  dlg = page.getByRole("dialog", { name: "Edit checklist item" });
  await dlg.locator("#se-n").fill("IRB/IEC Approval Letter (current version)");
  check(await dlg.getByRole("button", { name: "Save changes" }).isDisabled(), "a new description needs a reason");
  await dlg.locator("#se-r").fill("Name the version");
  await dlg.getByRole("button", { name: "Save changes" }).click();
  await page.getByRole("status").filter({ hasText: "Item updated." }).waitFor({ timeout: 30000 });
  await page.getByRole("button", { name: "Add item" }).click();
  dlg = page.getByRole("dialog", { name: "Add checklist item" });
  await dlg.locator("#sa-n").fill("Lab certificates (CAP/CLIA) and normal ranges");
  await dlg.getByRole("button", { name: "Add item" }).click();
  await page.getByRole("status").filter({ hasText: "Item added." }).waitFor({ timeout: 30000 });
  const rows = page.getByRole("region", { name: "Checklist" }).locator("tbody tr");
  check(await rows.count() === 12 && /Lab certificates/.test(await rows.last().innerText()), "the new item is added at the end");
  await shot(page, "1-checklist");

  const items = must(await svc.from("site_activation_items").select("*").eq("study_id", studyId).order("position"), "items").data;
  const irb = items.find((i) => i.item_name.startsWith("IRB/IEC Approval Letter"));
  check(irb.status === "Open" && irb.completed_at === null && irb.item_name === "IRB/IEC Approval Letter (current version)", "database: reopened and renamed");
  check(items.every((i) => i.created_by === coord.id) && items.at(-1).position === 12, "database: creator from the server, positions in order");
  const au = must(await svc.from("site360_audit_trail").select("action, reason").eq("entity_id", irb.id).order("created_at"), "audit").data;
  check(JSON.stringify(au.map((a) => a.action)) === JSON.stringify(["Activation item added", "Activation item done", "Activation item reopened", "Activation item edited"])
    && au[2].reason === "Approval letter version was wrong", `audit trail complete (${au.map((a) => a.action).join(", ")})`);

  // An Auditor can look but not change anything.
  await ctx.clearCookies();
  await page.evaluate(() => localStorage.clear());
  await signIn(page, aud);
  await openActivation(page);
  await rowOf(page, "Lab certificates").waitFor({ timeout: 60000 });
  check(await page.getByRole("button", { name: /^(Mark done|Edit|Reopen|Restore|Not applicable)/ }).count() === 0 && await page.getByRole("button", { name: "Add item" }).count() === 0, "Auditor: no change buttons");

  check(errors.length === 0, `no page errors${errors.length ? `: ${errors.join(" | ")}` : ""}`);
} catch (e) {
  console.error(e);
  for (const p of browser?.contexts().flatMap((c) => c.pages()) ?? []) await shot(p, "error").catch(() => {});
  failures.push(String(e));
} finally {
  if (browser) await browser.close();
  // Site360 audit rows are append-only and stay on DEV as test evidence.
  if (studyId) await svc.from("site_activation_items").delete().eq("study_id", studyId);
  if (siteId) { await svc.from("site_studies").delete().eq("site_id", siteId); await svc.from("sites").delete().eq("id", siteId); }
  if (studyId) await svc.from("studies").delete().eq("id", studyId);
  if (orgId) await svc.from("user_roles").delete().eq("org_id", orgId);
  if (userIds.length) await svc.from("site360_user_prefs").delete().in("user_id", userIds);
  for (const id of userIds) await svc.auth.admin.deleteUser(id);
  if (orgId) await svc.from("organizations").delete().eq("id", orgId);
  if (server) { if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(server.pid), "/T", "/F"], { shell: true }); else server.kill(); }
  console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL PASSED");
  process.exit(failures.length ? 1 : 0);
}
