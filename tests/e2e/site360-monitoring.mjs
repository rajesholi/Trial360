// Part 62b (docs/part62-plan.md): Monitoring Visits in a real browser (DEV Supabase only). A coordinator schedules a
// visit, confirms it, records it as done with the findings, adds an action item for a study team member that is
// overdue (red on the page and on the Summary), closes it with a resolution, records the follow-up letter and cancels
// a second visit with a reason. An Auditor can view only.
// Usage: node tests/e2e/site360-monitoring.mjs   (starts its own `next dev` on port 3100 with .env.dev)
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
const shot = (p, n) => p.screenshot({ path: `test-screenshots/e2e-p62b-${n}.png`, fullPage: true });
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
const coord = { email: `e2e-p62b-c-${run}@example.test`, password: `Pw-${randomUUID()}` };
const aud = { email: `e2e-p62b-a-${run}@example.test`, password: `Pw-${randomUUID()}` };
let orgId, siteId, studyId, server, browser;
const userIds = [];
const pad = (n) => String(n).padStart(2, "0");
const iso = (offset) => { const d = new Date(Date.now() + offset * 86400000); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const ITEM = "File the signed CV of the sub-investigator";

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
async function openMonitoring(page) {
  await page.goto(`${BASE}/site360/studies/${studyId}/monitoring`, { waitUntil: "networkidle", timeout: 120000 });
  await page.getByRole("heading", { name: "Monitoring Visits" }).waitFor({ timeout: 90000 });
}
const visitDialog = (page, type) => page.getByRole("dialog", { name: new RegExp(`^${type} · `) });

try {
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-p62b-${run}`, type: "Site" }]).select("id").single(), "org").data.id;
  await makeUser(coord, "Site Coordinator", "Casey Coord");
  await makeUser(aud, "Auditor", "Alex Auditor");
  studyId = must(await svc.from("studies").insert([{ org_id: orgId, user_id: coord.id, study_id: `P62B-${run}`, status: "Active", protocol: "P62b E2E", phase: "Phase II", sponsor: "E2E" }]).select("id").single(), "study").data.id;
  siteId = must(await svc.from("sites").insert([{ org_id: orgId, site_name: `E2E Site ${run}`, site_code: "101", status: "Active" }]).select("id").single(), "site").data.id;
  must(await svc.from("site_studies").insert([{ site_id: siteId, study_id: studyId, org_id: orgId, status: "Active" }]), "site study");
  must(await svc.from("study_members").insert([{ org_id: orgId, study_id: studyId, user_id: coord.id, email: coord.email, full_name: "Casey Coord", role: "Site Coordinator", is_active: true }]), "team");

  await startServer();
  browser = await chromium.launch({ channel: "chrome" });
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });

  await signIn(page, coord);
  await openMonitoring(page);
  check(await page.getByText("No visits booked. Use Schedule visit").isVisible(), "empty state");

  // Schedule two visits: one today (to complete) and one next month (to cancel).
  for (const [type, date] of [["Interim monitoring", iso(0)], ["Close-out", iso(30)]]) {
    await page.getByRole("button", { name: "Schedule visit" }).click();
    const dlg = page.getByRole("dialog", { name: "Schedule a monitoring visit" });
    await dlg.locator("#mv-t").selectOption(type);
    await dlg.locator("#mv-d").fill(date);
    await dlg.locator("#mv-cn").fill("Jordan CRA");
    await dlg.locator("#mv-ce").fill("not-an-email");
    check(await dlg.getByRole("button", { name: "Schedule visit" }).isDisabled(), `${type}: a bad CRA email blocks saving`);
    await dlg.locator("#mv-ce").fill("jordan.cra@cro.example");
    await dlg.getByRole("button", { name: "Schedule visit" }).click();
    await page.getByRole("status").filter({ hasText: `${type} visit scheduled` }).waitFor({ timeout: 30000 });
  }
  check(await page.getByRole("region", { name: "Upcoming visits" }).locator("tbody tr").count() === 2, "two upcoming visits");

  // Confirm, then record it as done with the findings.
  await page.getByRole("button", { name: /^Open Interim monitoring/ }).click();
  let vd = visitDialog(page, "Interim monitoring");
  await vd.getByRole("button", { name: "Mark confirmed" }).click();
  await page.getByRole("dialog", { name: "Mark visit confirmed" }).getByRole("button", { name: "Mark visit confirmed" }).click();
  await vd.getByText("Confirmed", { exact: true }).waitFor({ timeout: 30000 });
  await vd.getByRole("button", { name: "Record visit done" }).click();
  let sd = page.getByRole("dialog", { name: "Record visit done" });
  check(await sd.getByRole("button", { name: "Record visit done" }).isDisabled(), "findings are required");
  await sd.locator("#vs-t").fill("2 consent queries; one sub-investigator CV missing from the ISF");
  await sd.getByRole("button", { name: "Record visit done" }).click();
  await vd.getByText("Completed, report due").waitFor({ timeout: 30000 });
  check(await vd.getByText("one sub-investigator CV missing").isVisible(), "findings shown on the visit");

  // Add an action item owned by Casey, due yesterday (overdue).
  await vd.getByRole("button", { name: "Add action item" }).click();
  const idlg = page.getByRole("dialog", { name: "Add action item" });
  await idlg.locator("#ai-d").fill(ITEM);
  await idlg.locator("#ai-p").selectOption("High");
  await idlg.locator("#ai-due").fill(iso(-1));
  await idlg.locator("#ai-o").selectOption({ label: "Casey Coord (Site Coordinator)" });
  await idlg.getByRole("button", { name: "Add action item" }).click();
  await vd.getByText(ITEM).waitFor({ timeout: 30000 });
  await page.keyboard.press("Escape");
  const open = page.getByRole("region", { name: "Open action items" });
  await open.getByText(/^Overdue · /).waitFor({ timeout: 30000 });
  check(await open.getByText("Casey Coord").isVisible(), "the open item shows its owner and is marked overdue");
  await shot(page, "1-overdue-item");

  // The Summary lists the overdue item under Needs attention.
  await page.goto(`${BASE}/site360/studies/${studyId}/summary`, { waitUntil: "networkidle", timeout: 120000 });
  await page.getByRole("region", { name: "Needs attention" }).getByText(`Monitoring action item: ${ITEM}`).waitFor({ timeout: 60000 })
    .then(() => check(true, "Summary lists the overdue action item"), () => check(false, "Summary lists the overdue action item"));

  // Close the item with a resolution, record the follow-up letter, cancel the second visit.
  await openMonitoring(page);
  await page.getByRole("button", { name: `Close action item: ${ITEM}` }).click();
  const cd = page.getByRole("dialog", { name: "Close action item" });
  await cd.locator("#is-t").fill("CV signed and filed in the ISF");
  await cd.getByRole("button", { name: "Close item" }).click();
  vd = visitDialog(page, "Interim monitoring");
  await vd.getByText(/Closed .*: CV signed and filed in the ISF/).waitFor({ timeout: 30000 });
  await vd.getByRole("button", { name: "Follow-up letter received" }).click();
  sd = page.getByRole("dialog", { name: "Follow-up letter received" });
  await sd.getByRole("button", { name: "Follow-up letter received" }).click();
  await vd.getByText("Report received").waitFor({ timeout: 30000 });
  await page.keyboard.press("Escape");
  check(await page.getByRole("region", { name: "Open action items" }).getByText("No open action items.").isVisible(), "no open action items left");

  await page.getByRole("button", { name: /^Open Close-out/ }).click();
  vd = visitDialog(page, "Close-out");
  await vd.getByRole("button", { name: "Cancel visit" }).click();
  sd = page.getByRole("dialog", { name: "Cancel visit" });
  await sd.locator("#vs-t").fill("Sponsor moved close-out to next quarter");
  await sd.getByRole("button", { name: "Cancel visit" }).click();
  await vd.getByText(/Sponsor moved close-out to next quarter/).waitFor({ timeout: 30000 });
  await page.keyboard.press("Escape");
  const past = page.getByRole("region", { name: "Past visits" });
  check(await past.locator("tbody tr").count() === 2 && await page.getByText("No visits booked. Use Schedule visit").isVisible(), "both visits now under Past visits; none upcoming");
  await shot(page, "2-done");

  const visits = must(await svc.from("monitoring_visits").select("*").eq("study_id", studyId), "visits").data;
  const done = visits.find((v) => v.visit_type === "Interim monitoring");
  const cancelled = visits.find((v) => v.visit_type === "Close-out");
  check(done.status === "Report Finalized" && done.actual_date === iso(0) && done.letter_received_on === iso(0) && done.created_by === coord.id && done.completed_by_email === coord.email,
    "database: visit finalised, dates and people from the server");
  check(cancelled.status === "Cancelled" && cancelled.cancelled_by === coord.id && !!cancelled.cancelled_at, "database: cancelled visit kept with who and when");
  const it = must(await svc.from("monitoring_action_items").select("*").eq("visit_id", done.id).single(), "item").data;
  check(it.status === "Closed" && it.assigned_to === coord.id && it.resolved_by === coord.id && it.resolution === "CV signed and filed in the ISF", "database: item closed with resolution");
  const au = must(await svc.from("site360_audit_trail").select("action").in("entity_id", [done.id, it.id, cancelled.id]).order("created_at"), "audit").data.map((a) => a.action);
  check(["Monitoring visit scheduled", "Monitoring visit confirmed", "Monitoring visit completed", "Monitoring action item added", "Monitoring action item closed", "Monitoring report finalised", "Monitoring visit cancelled"]
    .every((a) => au.includes(a)), `audit trail complete (${au.join(", ")})`);

  // An Auditor can look but not change anything.
  await ctx.clearCookies();
  await page.evaluate(() => localStorage.clear());
  await signIn(page, aud);
  await openMonitoring(page);
  check(await page.getByRole("button", { name: "Schedule visit" }).count() === 0, "Auditor: no Schedule visit button");
  await page.getByRole("button", { name: /^Open Interim monitoring/ }).click();
  vd = visitDialog(page, "Interim monitoring");
  await vd.getByText(ITEM).waitFor({ timeout: 30000 });
  check(await vd.getByRole("button", { name: /action item/ }).count() === 0, "Auditor: no add, edit, close or reopen buttons");

  check(errors.length === 0, `no page errors${errors.length ? `: ${errors.join(" | ")}` : ""}`);
} catch (e) {
  console.error(e);
  for (const p of browser?.contexts().flatMap((c) => c.pages()) ?? []) await shot(p, "error").catch(() => {});
  failures.push(String(e));
} finally {
  if (browser) await browser.close();
  // Site360 audit rows are append-only and stay on DEV as test evidence.
  if (studyId) {
    await svc.from("monitoring_action_items").delete().eq("study_id", studyId);
    await svc.from("monitoring_visits").delete().eq("study_id", studyId);
    await svc.from("study_members").delete().eq("study_id", studyId);
  }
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
