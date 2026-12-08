// Part 62c (docs/part62-plan.md): Safety Reporting in a real browser (DEV Supabase only). A coordinator reports an SAE
// with its awareness time and sees the 24-hour clock (page and Summary), adds a follow-up, can't close before the
// sponsor is notified, records the notification, adds the outcome and closes the event. An Auditor can view only.
// Usage: node tests/e2e/site360-safety.mjs   (starts its own `next dev` on port 3100 with .env.dev)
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
const shot = (p, n) => p.screenshot({ path: `test-screenshots/e2e-p62c-${n}.png`, fullPage: true });
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
const coord = { email: `e2e-p62c-c-${run}@example.test`, password: `Pw-${randomUUID()}` };
const aud = { email: `e2e-p62c-a-${run}@example.test`, password: `Pw-${randomUUID()}` };
const PCODE = `S-${run}`;
let orgId, siteId, studyId, participantId, server, browser;
const userIds = [];
const pad = (n) => String(n).padStart(2, "0");
const localInput = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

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
async function openSafety(page) {
  await page.goto(`${BASE}/site360/studies/${studyId}/safety`, { waitUntil: "networkidle", timeout: 120000 });
  await page.getByRole("heading", { name: "Safety Reporting" }).waitFor({ timeout: 90000 });
}

try {
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-p62c-${run}`, type: "Site" }]).select("id").single(), "org").data.id;
  await makeUser(coord, "Site Coordinator", "Casey Coord");
  await makeUser(aud, "Auditor", "Alex Auditor");
  studyId = must(await svc.from("studies").insert([{ org_id: orgId, user_id: coord.id, study_id: `P62C-${run}`, status: "Active", protocol: "P62c E2E", phase: "Phase II", sponsor: "E2E" }]).select("id").single(), "study").data.id;
  siteId = must(await svc.from("sites").insert([{ org_id: orgId, site_name: `E2E Site ${run}`, site_code: "101", status: "Active" }]).select("id").single(), "site").data.id;
  must(await svc.from("site_studies").insert([{ site_id: siteId, study_id: studyId, org_id: orgId, status: "Active" }]), "site study");
  participantId = must(await svc.from("participants").insert([{ org_id: orgId, study_id: studyId, site_id: siteId, participant_code: PCODE,
    full_name: "Sam Participant", status: "active" }]).select("id").single(), "participant").data.id;

  await startServer();
  browser = await chromium.launch({ channel: "chrome" });
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });

  await signIn(page, coord);
  await openSafety(page);
  check(await page.getByText("No open events.").isVisible(), "empty state");

  // Report an SAE the site became aware of 20 hours ago.
  await page.getByRole("button", { name: "Report AE" }).click();
  let dlg = page.getByRole("dialog", { name: "Report Adverse Event" });
  await dlg.waitFor();
  check(await dlg.getByText("Choose the participant who had the event.").isVisible(), "asks for the participant");
  await dlg.getByRole("combobox", { name: "Participant", exact: true }).selectOption({ label: PCODE });
  await dlg.getByPlaceholder("Describe the adverse event...").fill("Admitted with febrile neutropenia");
  await dlg.locator("#ae-s").selectOption("Severe");
  await dlg.getByText("Serious adverse event (SAE)").click();
  check(await dlg.getByText("within 24 hours of the site becoming aware").isVisible(), "SAE section explains the 24-hour rule");
  check(await dlg.getByRole("button", { name: "Save" }).isDisabled(), "Save waits for the seriousness criterion");
  await dlg.locator("#ae-cat").selectOption("Hospitalisation");
  await dlg.locator("#ae-aw").fill(localInput(new Date(Date.now() - 20 * 3600_000)));
  check(await dlg.getByText("What happens next:").isVisible(), "What happens next is shown");
  await dlg.getByRole("button", { name: "Save" }).click();
  await page.getByText(/AE-001 reported as an SAE\. Report it to the sponsor by/).waitFor({ timeout: 30000 });
  check(true, "SAE reported, with the deadline in the message");
  const row = page.locator("tbody tr", { hasText: "AE-001" });
  check(/SAE/.test(await row.innerText()) && / left/.test(await row.innerText()), "the row shows SAE and the time left");
  check(await page.getByRole("region", { name: "SAE reports due" }).isVisible(), "SAE-not-yet-reported box is shown");
  await shot(page, "1-sae-due");

  // The Summary lists it under Needs attention.
  await page.goto(`${BASE}/site360/studies/${studyId}/summary`, { waitUntil: "networkidle", timeout: 120000 });
  await page.getByRole("region", { name: "Needs attention" }).getByText(/SAE AE-001: report to the sponsor by/).waitFor({ timeout: 60000 });
  check(true, "Summary lists the SAE under Needs attention");

  // Follow-up, then closing is refused until the sponsor is notified.
  await openSafety(page);
  await page.getByRole("button", { name: "Open AE-001" }).click();
  dlg = page.getByRole("dialog", { name: "AE-001 · SAE" });
  await dlg.waitFor();
  await dlg.getByText("No follow-ups yet.").waitFor({ timeout: 30000 }).then(() => check(true, "no follow-ups yet"), () => check(false, "no follow-ups yet"));
  await dlg.getByRole("textbox", { name: "New follow-up" }).fill("Discharged home on day 3");
  await dlg.getByRole("button", { name: "Add follow-up" }).click();
  await dlg.getByText("Discharged home on day 3").waitFor({ timeout: 30000 });
  check(await dlg.getByText(coord.email).first().isVisible(), "follow-up shows who added it");
  await dlg.getByRole("button", { name: "Close event" }).click();
  let st = page.getByRole("dialog", { name: "Close AE-001" });
  await st.waitFor();
  check(await st.getByText("Record that the sponsor was notified first.").isVisible() && await st.getByText("Record the outcome first (Edit).").isVisible(), "close explains what is missing");
  await st.locator("#st-note").fill("Trying to close");
  await st.getByRole("button", { name: "Close event" }).click();
  await st.getByRole("alert").waitFor({ timeout: 30000 });
  check(/sponsor was notified/.test(await st.getByRole("alert").innerText()), "the server refuses to close an SAE before notification");
  await st.getByRole("button", { name: "Cancel" }).click();

  // Record the notification (Phone, reference), within 24 hours.
  dlg = page.getByRole("dialog", { name: "AE-001 · SAE" });
  await dlg.getByRole("button", { name: "Record sponsor notified" }).click();
  const nt = page.getByRole("dialog", { name: "Record sponsor notification · AE-001" });
  await nt.waitFor();
  await nt.locator("#nt-at").fill(localInput(new Date(Date.now() - 2 * 3600_000)));
  await nt.locator("#nt-m").selectOption("Phone");
  await nt.locator("#nt-ref").fill("SAE-0042");
  await nt.getByRole("button", { name: "Record" }).click();
  await page.getByText("Sponsor notification recorded for AE-001.").waitFor({ timeout: 30000 });
  dlg = page.getByRole("dialog", { name: "AE-001 · SAE" });
  check(await dlg.getByText("Sponsor notified", { exact: true }).first().isVisible() && await dlg.getByText(/By Phone, reference SAE-0042/).isVisible(), "clock stopped: Sponsor notified by phone with the reference");

  // Outcome via Edit (with a reason), then close.
  await dlg.getByRole("button", { name: "Edit" }).click();
  const ed = page.getByRole("dialog", { name: "Edit AE-001" });
  await ed.waitFor();
  await ed.locator("#ae-out").selectOption("Recovered");
  check(await ed.getByRole("button", { name: "Save changes" }).isDisabled(), "an edit needs a reason");
  await ed.locator("#ae-why").fill("Outcome confirmed at the follow-up call");
  await ed.getByRole("button", { name: "Save changes" }).click();
  await page.getByText("AE-001 updated.").waitFor({ timeout: 30000 });
  dlg = page.getByRole("dialog", { name: "AE-001 · SAE" });
  await dlg.getByRole("button", { name: "Close event" }).click();
  st = page.getByRole("dialog", { name: "Close AE-001" });
  await st.locator("#st-note").fill("Recovered; final follow-up sent to the sponsor");
  await st.getByRole("button", { name: "Close event" }).click();
  await page.getByText("AE-001: closed.").waitFor({ timeout: 30000 });
  await page.keyboard.press("Escape");
  await page.getByRole("tab", { name: "Closed" }).click();
  check(/Closed/.test(await page.locator("tbody tr", { hasText: "AE-001" }).innerText()), "the event shows as Closed");
  await shot(page, "2-closed");

  const ae = must(await svc.from("ae_reports").select("*").eq("study_id", studyId).single(), "ae row").data;
  check(ae.status === "Closed" && ae.outcome === "Recovered" && ae.sponsor_notified_method === "Phone" && ae.reported_by === coord.id, "database: closed, outcome, notified by phone, reporter from the server");
  const fu = must(await svc.from("ae_followups").select("note").eq("ae_id", ae.id), "followups").data;
  check(fu.length === 1, "database: one follow-up");
  const au = must(await svc.from("site360_audit_trail").select("action").eq("entity_id", ae.id).order("created_at"), "audit").data.map((a) => a.action);
  check(JSON.stringify(au) === JSON.stringify(["SAE reported", "AE follow-up added", "Sponsor notified of SAE", "AE edited", "AE closed"]), `audit trail complete (${au.join(", ")})`);

  // An Auditor can look but not change anything.
  await ctx.clearCookies();
  await page.evaluate(() => localStorage.clear());
  await signIn(page, aud);
  await openSafety(page);
  check(await page.getByRole("button", { name: "Report AE" }).count() === 0, "Auditor: no Report AE button");
  await page.getByRole("tab", { name: "All" }).click();
  await page.getByRole("button", { name: "Open AE-001" }).click();
  dlg = page.getByRole("dialog", { name: "AE-001 · SAE" });
  await dlg.waitFor();
  check(await dlg.getByRole("button", { name: "Reopen" }).count() === 0 && await dlg.getByRole("button", { name: "Void" }).count() === 0, "Auditor: no Reopen or Void");
  await dlg.getByText("Discharged home on day 3").waitFor({ timeout: 30000 }).then(() => check(true, "Auditor: sees the follow-up"), () => check(false, "Auditor: sees the follow-up"));

  check(errors.length === 0, `no page errors${errors.length ? `: ${errors.join(" | ")}` : ""}`);
} catch (e) {
  console.error(e);
  for (const p of browser?.contexts().flatMap((c) => c.pages()) ?? []) await shot(p, "error").catch(() => {});
  failures.push(String(e));
} finally {
  if (browser) await browser.close();
  // Site360 audit rows are append-only and stay on DEV as test evidence.
  if (studyId) {
    await svc.from("ae_followups").delete().eq("study_id", studyId);
    await svc.from("ae_reports").delete().eq("study_id", studyId);
  }
  if (participantId) await svc.from("participants").delete().eq("id", participantId);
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
