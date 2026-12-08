// Fix 19: in a real browser (DEV Supabase only), a Site360 coordinator enrols a Screening participant with a reason,
// the counters and Enrolled date update, and the Participant360 Invite button appears.
// Usage: node tests/e2e/site360-participant-status.mjs   (starts its own `next dev` on port 3100 with .env.dev)
// Requirements (Participant360 URS, docs/participant360/validation/requirements.csv): PTP-05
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
const shot = (p, n) => p.screenshot({ path: `test-screenshots/e2e-f19-${n}.png`, fullPage: true });
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
const coord = { email: `e2e-f19-c-${run}@example.test`, password: `Pw-${randomUUID()}` };
let orgId, siteId, studyId, participantId, server, browser;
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

// The counter cards: a number div followed by a label div ("Screening", "Enrolled", ...).
const counter = async (page, label) =>
  Number(await page.locator(`xpath=//div[normalize-space(text())='${label}']/preceding-sibling::div[1]`).first().innerText());

try {
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-f19-${run}`, type: "Site" }]).select("id").single(), "org").data.id;
  coord.id = must(await svc.auth.admin.createUser({ email: coord.email, password: coord.password, email_confirm: true }), "user").data.user.id;
  userIds.push(coord.id);
  must(await svc.from("user_roles").insert([{ user_id: coord.id, org_id: orgId, role: "Site Coordinator", email: coord.email, full_name: "Casey Coord", is_active: true }]), "role");
  studyId = must(await svc.from("studies").insert([{ org_id: orgId, user_id: coord.id, study_id: `F19-${run}`, status: "Active", protocol: "F19 E2E", phase: "Phase II", sponsor: "E2E" }]).select("id").single(), "study").data.id;
  siteId = must(await svc.from("sites").insert([{ org_id: orgId, site_name: `E2E Site ${run}`, site_code: "101", pi_name: "Dr Pat Lee", status: "Active" }]).select("id").single(), "site").data.id;
  must(await svc.from("site_studies").insert([{ site_id: siteId, study_id: studyId, org_id: orgId, status: "Active" }]), "site study");
  participantId = must(await svc.from("participants").insert([{ org_id: orgId, study_id: studyId, site_id: siteId, participant_code: `S-${run}`,
    full_name: "Sam Screening", email: `e2e-f19-p-${run}@example.test`, status: "screening" }]).select("id").single(), "participant").data.id;

  await startServer();
  browser = await chromium.launch({ channel: "chrome" });
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });

  await page.goto(`${BASE}/site360/login`, { waitUntil: "networkidle", timeout: 180000 });
  await page.fill('input[type="email"]', coord.email);
  await page.fill('input[type="password"]', coord.password);
  await page.getByRole("button", { name: /sign in/i }).first().click();
  await page.waitForURL(/\/site360(\/)?$/, { timeout: 60000 }).catch(() => {});
  await page.getByRole("button", { name: "Participants" }).first().click();
  const row = page.locator("tr", { hasText: `S-${run}` });
  await row.waitFor({ timeout: 60000 });

  // Before: Screening, no enrolment date, no Invite button.
  check(await row.getByText("Screening", { exact: true }).isVisible(), "row shows Screening");
  check((await row.locator("td").nth(6).innerText()).trim() === "-", "Enrolled date is '-' before enrolment");
  check(await row.getByRole("button", { name: "Invite" }).count() === 0, "no Invite button while Screening");
  check(await counter(page, "Screening") === 1 && await counter(page, "Enrolled") === 0, "counters: Screening 1, Enrolled 0");
  await shot(page, "1-before");

  // Change to Enrolled: the button stays off until a reason is given.
  await row.getByRole("button", { name: `Change status of S-${run}` }).click();
  const dialog = page.getByRole("dialog", { name: "Change participant status" });
  await dialog.waitFor();
  await dialog.locator("select").selectOption("enrolled");
  check(await dialog.getByText(/What happens next: the enrolment date is set to now/).isVisible(), "dialog explains what happens next");
  const submit = dialog.getByRole("button", { name: "Change to Enrolled" });
  check(await submit.isDisabled(), "button is disabled until a reason is given");
  await dialog.locator("textarea").fill("Consent signed, eligibility confirmed by PI");
  check(await submit.isEnabled(), "button is enabled with a reason");
  await shot(page, "2-dialog");
  await submit.click();
  await dialog.waitFor({ state: "detached", timeout: 30000 });

  // After: Enrolled, date set, counters moved, Invite button available.
  await row.getByText("Enrolled", { exact: true }).waitFor({ timeout: 30000 });
  await row.getByRole("button", { name: "Invite" }).waitFor({ timeout: 30000 });
  check(true, "row shows Enrolled and the Invite button appears");
  check((await row.locator("td").nth(6).innerText()).trim() === new Date().toLocaleDateString("en-US"), "Enrolled date is today");
  check(await counter(page, "Screening") === 0 && await counter(page, "Enrolled") === 1, "counters: Screening 0, Enrolled 1");
  await shot(page, "3-after");

  const audit = must(await svc.from("p360_audit_trail").select("action, actor_id, detail").eq("participant_id", participantId), "audit").data;
  check(audit.length === 1 && audit[0].action === "Participant status changed" && audit[0].actor_id === coord.id
    && audit[0].detail.reason === "Consent signed, eligibility confirmed by PI", "audit entry with who and why");
  check(errors.length === 0, `no page errors${errors.length ? `: ${errors.join(" | ")}` : ""}`);
} catch (e) {
  console.error("E2E aborted:", e);
  failures.push(String(e?.message ?? e));
} finally {
  if (browser) await browser.close();
  if (participantId) {
    await svc.from("p360_audit_trail").delete().eq("participant_id", participantId);
    await svc.from("participant_activities").delete().eq("participant_id", participantId);
    await svc.from("participants").delete().eq("id", participantId);
  }
  if (siteId) { await svc.from("site_studies").delete().eq("site_id", siteId); await svc.from("sites").delete().eq("id", siteId); }
  if (studyId) await svc.from("studies").delete().eq("id", studyId);
  if (orgId) { await svc.from("p360_audit_trail").delete().eq("org_id", orgId); await svc.from("user_roles").delete().eq("org_id", orgId); }
  for (const id of userIds) await svc.auth.admin.deleteUser(id);
  if (orgId) await svc.from("organizations").delete().eq("id", orgId);
  if (server) { if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(server.pid), "/T", "/F"], { shell: true }); else server.kill(); }
  console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL PASSED");
  process.exit(failures.length ? 1 : 0);
}
