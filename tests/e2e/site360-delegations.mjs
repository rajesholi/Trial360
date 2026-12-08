// Part 64a: in a real browser (DEV Supabase only), the Site360 delegation log. A coordinator adds a delegation for a
// study team member (Add disabled until valid), it shows Awaiting PI signature with a missing-training warning; the PI
// signs with a password (a wrong one is refused) and it becomes Active; the coordinator ends it with a reason and it
// moves to ended delegations. An Auditor sees the log without Add, Sign or End buttons.
// Usage: node tests/e2e/site360-delegations.mjs   (starts its own `next dev` on port 3100 with .env.dev)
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
const shot = (p, n) => p.screenshot({ path: `test-screenshots/e2e-p64a-${n}.png`, fullPage: true });
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
const coord = { email: `e2e-p64a-c-${run}@example.test`, password: `Pw-${randomUUID()}`, name: "Casey Coord" };
const pi = { email: `e2e-p64a-pi-${run}@example.test`, password: `Pw-${randomUUID()}`, name: "Dr Pat Lee" };
const nurse = { email: `e2e-p64a-n-${run}@example.test`, password: `Pw-${randomUUID()}`, name: `Nora Nurse ${run}` };
const aud = { email: `e2e-p64a-a-${run}@example.test`, password: `Pw-${randomUUID()}`, name: "Alex Auditor" };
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
async function makeUser(u, role) {
  u.id = must(await svc.auth.admin.createUser({ email: u.email, password: u.password, email_confirm: true }), "user").data.user.id;
  userIds.push(u.id);
  must(await svc.from("user_roles").insert([{ user_id: u.id, org_id: orgId, role, email: u.email, full_name: u.name, is_active: true }]), "role");
}
async function signIn(page, u) {
  await page.context().clearCookies();
  await page.goto(`${BASE}/site360/login`, { waitUntil: "networkidle", timeout: 180000 });
  await page.evaluate(() => localStorage.clear());
  await page.goto(`${BASE}/site360/login`, { waitUntil: "networkidle", timeout: 180000 });
  await page.fill('input[type="email"]', u.email);
  await page.fill('input[type="password"]', u.password);
  await page.getByRole("button", { name: /sign in/i }).first().click();
  await page.waitForURL(/\/site360(\/)?$/, { timeout: 60000 }).catch(() => {});
}
async function openLog(page) {
  await page.goto(`${BASE}/site360/studies/${studyId}/team`, { waitUntil: "networkidle", timeout: 120000 });
  await page.getByRole("tab", { name: "Delegation log" }).click({ timeout: 90000 });
  await page.getByText(/Which study tasks each person may do/).waitFor({ timeout: 30000 });
}
const nurseRow = (page) => page.locator("tbody tr", { hasText: nurse.name }).first();

try {
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-p64a-${run}`, type: "Site" }]).select("id").single(), "org").data.id;
  await makeUser(coord, "Site Coordinator");
  await makeUser(pi, "Investigator");
  await makeUser(nurse, "Site Coordinator");
  await makeUser(aud, "Auditor");
  studyId = must(await svc.from("studies").insert([{ org_id: orgId, user_id: coord.id, study_id: `P64A-${run}`, status: "Active", protocol: "P64A E2E", phase: "Phase II", sponsor: "E2E" }]).select("id").single(), "study").data.id;
  siteId = must(await svc.from("sites").insert([{ org_id: orgId, site_name: `E2E Site ${run}`, site_code: "101", pi_name: pi.name, status: "Active" }]).select("id").single(), "site").data.id;
  must(await svc.from("site_studies").insert([{ site_id: siteId, study_id: studyId, org_id: orgId, status: "Active" }]), "site study");
  const member = (u, role) => ({ org_id: orgId, study_id: studyId, user_id: u.id, email: u.email, full_name: u.name, role, is_active: true });
  must(await svc.from("study_members").insert([member(coord, "Site Coordinator"), member(pi, "PI"), member(nurse, "CRC")]), "team");

  await startServer();
  browser = await chromium.launch({ channel: "chrome" });
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });

  // 1. Coordinator: empty log, add a delegation.
  await signIn(page, coord);
  await openLog(page);
  check(await page.getByText("No delegations yet. Use Add delegation").waitFor({ timeout: 30000 }).then(() => true, () => false), "empty state explains the first step");
  await page.getByRole("button", { name: "Add delegation" }).click();
  let dlg = page.getByRole("dialog", { name: "Add a delegation" });
  await dlg.waitFor();
  check(await dlg.getByRole("button", { name: "Add delegation" }).isDisabled(), "Add is disabled until a person and a task are chosen");
  await dlg.locator("#dl-person").selectOption({ label: `${nurse.name} (CRC)` });
  check(await dlg.getByText("Choose at least one task.").isVisible(), "explains that a task is needed");
  await dlg.getByLabel("Vital signs").check();
  await dlg.getByLabel("Dispense study drug").check();
  await dlg.locator("#dl-role").fill("Research nurse");
  check(await dlg.getByText("What happens next:").isVisible(), "add dialog shows What happens next");
  await shot(page, "1-add");
  await dlg.getByRole("button", { name: "Add delegation" }).click();
  await dlg.waitFor({ state: "detached", timeout: 30000 });
  await page.getByRole("status").filter({ hasText: "It applies once the PI signs it" }).waitFor({ timeout: 30000 });
  const row = await nurseRow(page).innerText();
  check(row.includes("Awaiting PI signature"), "new delegation is awaiting the PI's signature");
  check(row.includes("Vital signs") && row.includes("Dispense study drug"), "row lists the delegated tasks");
  check(row.includes("No current training is recorded"), "row warns that no training is recorded");
  check(await page.getByRole("button", { name: /Sign \d+ as PI/ }).count() === 0, "coordinator has no Sign button");
  await shot(page, "2-awaiting");

  // 2. PI: wrong password refused, then signs.
  await signIn(page, pi);
  await openLog(page);
  await page.getByRole("button", { name: "Sign 1 as PI" }).click();
  dlg = page.getByRole("dialog", { name: "Sign the delegation log" });
  await dlg.waitFor();
  check(await dlg.getByText("Meaning of your signature:").isVisible(), "sign dialog states the meaning of the signature");
  check(await dlg.getByRole("button", { name: "Sign 1" }).isDisabled(), "Sign disabled until the password is entered");
  await dlg.locator("#dl-pw").fill("not-my-password");
  await dlg.getByRole("button", { name: "Sign 1" }).click();
  await dlg.getByRole("alert").filter({ hasText: "password is not correct" }).waitFor({ timeout: 30000 });
  check(true, "a wrong password is refused");
  await dlg.locator("#dl-pw").fill(pi.password);
  await shot(page, "3-sign");
  await dlg.getByRole("button", { name: "Sign 1" }).click();
  await dlg.waitFor({ state: "detached", timeout: 30000 });
  await page.getByRole("status").filter({ hasText: "You signed 1 delegation" }).waitFor({ timeout: 30000 });
  const signed = await nurseRow(page).innerText();
  check(signed.includes("Active") && signed.includes(pi.email), "signed delegation is Active and shows the PI");

  // 3. Database: server stamps and audit.
  const d = must(await svc.from("staff_delegations").select("id, signed_by, signed_at, created_by").eq("study_id", studyId).single(), "delegation").data;
  check(d.signed_by === pi.id && d.created_by === coord.id && Math.abs(Date.now() - new Date(d.signed_at).getTime()) < 600000, "database records the PI, the coordinator and server time");
  const audit = must(await svc.from("site360_audit_trail").select("action").eq("entity_id", d.id), "audit").data.map((a) => a.action);
  check(audit.includes("Delegation added") && audit.includes("Delegation signed by PI"), "audit trail has the add and the signature");

  // 4. Auditor: read only.
  await signIn(page, aud);
  await openLog(page);
  await nurseRow(page).waitFor({ timeout: 30000 });
  check(await page.getByRole("button", { name: "Add delegation" }).count() === 0 && await page.getByRole("button", { name: /^End the delegation/ }).count() === 0, "auditor has no Add or End buttons");

  // 5. Coordinator ends it with a reason.
  await signIn(page, coord);
  await openLog(page);
  await page.getByRole("button", { name: `End the delegation for ${nurse.name}` }).click();
  dlg = page.getByRole("dialog", { name: `End the delegation for ${nurse.name}` });
  await dlg.waitFor();
  check(await dlg.getByRole("button", { name: "End delegation" }).isDisabled(), "End disabled without a reason");
  await dlg.locator("#dl-reason").fill("Tasks changed");
  await dlg.getByRole("button", { name: "End delegation" }).click();
  await dlg.waitFor({ state: "detached", timeout: 30000 });
  await page.getByRole("status").filter({ hasText: "has ended" }).waitFor({ timeout: 30000 });
  await page.getByRole("button", { name: /Show ended delegations \(1\)/ }).click();
  check(await page.getByText("Tasks changed").isVisible(), "ended delegation keeps the reason");
  await shot(page, "4-ended");

  check(errors.length === 0, `no page errors${errors.length ? `: ${errors.join(" | ")}` : ""}`);
} catch (e) {
  console.error("E2E aborted:", e);
  failures.push(String(e?.message ?? e));
} finally {
  if (browser) await browser.close();
  // Delegations and Site360 audit rows can't be deleted (by design) and stay on DEV with their site, study and org.
  if (studyId) await svc.from("study_members").delete().eq("study_id", studyId);
  if (orgId) await svc.from("user_roles").delete().eq("org_id", orgId);
  for (const id of userIds) await svc.auth.admin.deleteUser(id);
  if (server) { if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(server.pid), "/T", "/F"], { shell: true }); else server.kill(); }
  console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL PASSED");
  process.exit(failures.length ? 1 : 0);
}
