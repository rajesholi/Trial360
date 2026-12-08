// Part 47 (docs/part47-plan.md): study schedules in a real browser, DEV Supabase only.
// A Site Coordinator drafts a daily schedule (problems, live summary and burden shown); only an Investigator activates
// it; a participant enrolled afterwards gets windows at once, sees "Start now" for today's open window and answers it;
// ending the schedule cancels the windows that haven't started.
// Usage: node tests/e2e/p360-schedules.mjs   (starts its own `next dev` on port 3100 with .env.dev and email off)
// Requirements (Participant360 URS, docs/participant360/validation/requirements.csv): PTP-10, PTP-11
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
const shot = (p, n) => p.screenshot({ path: `test-screenshots/e2e-p47-${n}.png`, fullPage: true });
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
const pw = () => `Pw-${randomUUID()}`;
const coord = { email: `e2e-p47-c-${run}@example.test`, password: pw() };
const inv = { email: `e2e-p47-i-${run}@example.test`, password: pw() };
const patient = { email: `e2e-p47-p-${run}@example.test`, password: `Diary${run}2026` };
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

async function newPage(width = 1400) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });
  return { page, errors, ctx };
}

async function site360Login(page, who) {
  await page.goto(`${BASE}/site360/login`, { waitUntil: "networkidle", timeout: 180000 });
  await page.fill('input[type="email"]', who.email);
  await page.fill('input[type="password"]', who.password);
  await page.getByRole("button", { name: /sign in/i }).first().click();
  await page.waitForURL(/\/site360(\/)?$/, { timeout: 60000 }).catch(() => {});
}

try {
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-p47-${run}`, type: "Site" }]).select("id").single(), "org").data.id;
  for (const [who, role, name] of [[coord, "Site Coordinator", "Casey Coord"], [inv, "Investigator", "Dr Ivy Inv"]]) {
    who.id = must(await svc.auth.admin.createUser({ email: who.email, password: who.password, email_confirm: true }), "user").data.user.id;
    userIds.push(who.id);
    must(await svc.from("user_roles").insert([{ user_id: who.id, org_id: orgId, role, email: who.email, full_name: name, is_active: true }]), "role");
  }
  studyId = must(await svc.from("studies").insert([{ org_id: orgId, user_id: coord.id, study_id: `E47-${run}`, status: "Active", protocol: "P47 E2E", phase: "Phase II", sponsor: "E2E" }]).select("id").single(), "study").data.id;
  siteId = must(await svc.from("sites").insert([{ org_id: orgId, site_name: `E2E Site ${run}`, site_code: "101", pi_name: "Dr Ivy Inv", status: "Active" }]).select("id").single(), "site").data.id;
  must(await svc.from("site_studies").insert([{ site_id: siteId, study_id: studyId, org_id: orgId, status: "Active" }]), "site study");
  instrumentId = must(await svc.from("instruments").insert([{ org_id: orgId, name: `Evening diary ${run}`, estimated_minutes: 2, copyright_owner: "Own / public domain" }]).select("id").single(), "instrument").data.id;
  versionId = must(await svc.from("instrument_versions").insert([{ instrument_id: instrumentId, version_label: "1" }]).select("id").single(), "version").data.id;
  must(await svc.rpc("p360_apply_questionnaire", { p_version: versionId, p_q: { resourceType: "Questionnaire", item: [
    { linkId: "meds", type: "boolean", required: true, text: "Did you take your study medicine today?" }] } }), "questionnaire");
  must(await svc.from("instrument_versions").update({ status: "published", published_at: new Date().toISOString() }).eq("id", versionId), "publish");
  participantId = must(await svc.from("participants").insert([{ org_id: orgId, study_id: studyId, site_id: siteId, participant_code: `P-${run}`,
    full_name: "Dana Tester", email: patient.email, status: "screening" }]).select("id").single(), "participant").data.id;
  patient.id = must(await svc.auth.admin.createUser({ email: patient.email, password: patient.password, email_confirm: true }), "patient").data.user.id;
  userIds.push(patient.id);
  must(await svc.from("p360_accounts").insert([{ org_id: orgId, participant_id: participantId, auth_user_id: patient.id, status: "active", activated_at: new Date().toISOString() }]), "account");

  await startServer();
  browser = await chromium.launch({ channel: "chrome" });

  // 1. Coordinator drafts a schedule.
  const c = await newPage();
  await site360Login(c.page, coord);
  await c.page.goto(`${BASE}/site360/participant360/schedules`, { waitUntil: "networkidle", timeout: 120000 });
  await c.page.getByText("No schedules for this study yet").waitFor({ timeout: 120000 });
  check(await c.page.locator('aside[aria-label="Participant360 navigation"]').getByRole("button", { name: "Questionnaires" }).isVisible(), "the Participant360 sidebar links Questionnaires and Schedules");
  await c.page.getByRole("button", { name: "New schedule" }).click();
  const dlg = c.page.getByRole("dialog", { name: "New schedule" });
  await dlg.getByLabel("Number of windows").fill("3");
  await dlg.getByLabel("Days after enrolment").fill("0");
  await dlg.getByLabel("Opens at").fill("00:00");
  await dlg.getByLabel("Hours open").fill("30");
  check(await dlg.getByText("A window can't stay open past the start of the next one.").isVisible(), "overlapping windows are explained before saving");
  check(await dlg.getByRole("button", { name: "Save draft" }).isDisabled(), "Save is disabled while the schedule has a problem");
  await dlg.getByLabel("Hours open").fill("24");
  await dlg.getByText(/Every day for 3 days, on the day of enrolment/).waitFor();
  check(await dlg.getByText(/About 14 minutes per participant per week/).isVisible(), "the builder shows the burden per week");
  check(await dlg.getByText(/Window 1:/).isVisible(), "the builder previews the first windows");
  await shot(c.page, "1-builder");
  await dlg.getByRole("button", { name: "Save draft" }).click();
  await c.page.getByText("Draft schedule saved.").waitFor({ timeout: 60000 });
  check(await c.page.getByText("An Investigator or PI activates schedules.").isVisible(), "a Site Coordinator can't activate");

  // 2. Investigator activates.
  const i = await newPage();
  await site360Login(i.page, inv);
  await i.page.goto(`${BASE}/site360/participant360/schedules`, { waitUntil: "networkidle", timeout: 120000 });
  await i.page.getByRole("button", { name: "Activate" }).click();
  const a = i.page.getByRole("dialog", { name: "Activate schedule" });
  check(await a.getByText(/What happens next: .* is given to every participant/).isVisible(), "activate explains what happens next");
  await a.getByLabel("Reason").fill("Protocol section 8.2");
  await a.getByRole("button", { name: "Activate", exact: true }).click();
  await i.page.getByText(/Schedule activated\. 0 diary windows created\./).waitFor({ timeout: 60000 });
  check(true, "the schedule is active (nobody enrolled yet, so no windows)");
  await shot(i.page, "2-active");

  // 3. Site360 enrols the participant: windows are created at once.
  must(await svc.from("participants").update({ status: "Enrolled", enrolled_at: new Date().toISOString() }).eq("id", participantId), "enrol");
  const wins = must(await svc.from("participant_activities").select("id, occurrence, status").eq("participant_id", participantId).order("occurrence"), "windows").data;
  check(wins.length === 3, `enrolment created the participant's windows (${wins.length})`);

  // 4. Participant sees today's window open and answers it.
  const p = await newPage(420);
  await p.page.goto(`${BASE}/participant360/login`, { waitUntil: "networkidle", timeout: 120000 });
  await p.page.getByLabel("Email address").fill(patient.email);
  await p.page.getByLabel("Password", { exact: true }).fill(patient.password);
  await p.page.getByRole("button", { name: "Sign in", exact: true }).click();
  await p.page.waitForURL(`${BASE}/participant360`, { timeout: 60000 });
  const start = p.page.getByRole("button", { name: /Start now/ }).first();
  await start.waitFor({ timeout: 60000 });
  // Fix 23: a first visit opens the "How Participant360 works" guide (portal redesign); skip it before using the page.
  const guide = p.page.getByRole("dialog", { name: "How Participant360 works" });
  if (await guide.isVisible().catch(() => false)) { await guide.getByRole("button", { name: "Skip" }).click(); await guide.waitFor({ state: "hidden" }); }
  check(await p.page.getByText(/Open until/).first().isVisible(), "the portal shows the open window with its closing time");
  await shot(p.page, "3-portal");
  await start.click();
  await p.page.waitForURL(/\/participant360\/diary\?activity=/, { timeout: 60000 });
  await p.page.getByRole("radio", { name: "Yes" }).click();
  await p.page.getByRole("button", { name: "Next", exact: true }).click();
  await p.page.getByRole("button", { name: "Send my answers" }).click();
  await p.page.getByText("Thank you. Your answers were sent.").waitFor({ timeout: 60000 });
  const first = must(await svc.from("participant_activities").select("status").eq("id", wins[0].id).single(), "window 1").data;
  check(first.status === "completed", "today's window is completed");

  // 5. Investigator ends the schedule: windows that haven't started are cancelled.
  await i.page.getByRole("button", { name: "End schedule" }).click();
  const e = i.page.getByRole("dialog", { name: "End schedule" });
  await e.getByLabel("Reason").fill("Treatment period over");
  await e.getByRole("button", { name: "End schedule", exact: true }).click();
  await i.page.getByText(/Schedule ended\. 2 future windows cancelled\./).waitFor({ timeout: 60000 });
  check(true, "ending the schedule cancels the 2 windows that hadn't started");

  const allErrors = [...c.errors, ...i.errors, ...p.errors];
  check(allErrors.length === 0, `no page errors${allErrors.length ? `: ${allErrors.join(" | ")}` : ""}`);
} catch (err) {
  console.error("E2E aborted:", err);
  failures.push(String(err?.message ?? err));
} finally {
  if (browser) await browser.close();
  if (participantId) {
    await svc.from("p360_audit_trail").delete().eq("participant_id", participantId);
    await svc.from("p360_accounts").delete().eq("participant_id", participantId);
    await svc.from("participant_responses").delete().eq("participant_id", participantId);
    await svc.from("participant_activities").delete().eq("participant_id", participantId);
    await svc.from("participants").delete().eq("id", participantId);
  }
  if (orgId) await svc.from("study_instrument_config").delete().eq("org_id", orgId);
  if (versionId) { await svc.from("instrument_items").delete().eq("instrument_version_id", versionId); await svc.from("instrument_versions").delete().eq("id", versionId); }
  if (instrumentId) await svc.from("instruments").delete().eq("id", instrumentId);
  if (orgId) await svc.from("p360_audit_trail").delete().eq("org_id", orgId);
  if (siteId) { await svc.from("site_studies").delete().eq("site_id", siteId); await svc.from("sites").delete().eq("id", siteId); }
  if (studyId) await svc.from("studies").delete().eq("id", studyId);
  if (orgId) await svc.from("user_roles").delete().eq("org_id", orgId);
  for (const id of userIds) await svc.auth.admin.deleteUser(id);
  if (orgId) await svc.from("organizations").delete().eq("id", orgId);
  if (server) { if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(server.pid), "/T", "/F"], { shell: true }); else server.kill(); }
  console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL PASSED");
  process.exit(failures.length ? 1 : 0);
}
