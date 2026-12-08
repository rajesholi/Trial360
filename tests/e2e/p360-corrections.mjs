// Part 51: corrections in a real browser (DEV Supabase only). A participant reports a mistake from "My answers"; a
// coordinator sees it but can't decide; an Investigator approves it; the timeline shows the corrected answer next to
// the original; the Investigator raises a staff correction and can't decide their own.
// Usage: node tests/e2e/p360-corrections.mjs   (starts its own `next dev` on port 3100 with .env.dev)
// Requirements (Participant360 URS, docs/participant360/validation/requirements.csv): PTP-30, PTP-32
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
const shot = (p, n) => p.screenshot({ path: `test-screenshots/e2e-p51-${n}.png`, fullPage: true });
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
const coord = { email: `e2e-p51-c-${run}@example.test`, password: `Pw-${randomUUID()}` };
const inv = { email: `e2e-p51-pi-${run}@example.test`, password: `Pw-${randomUUID()}` };
const pat = { email: `e2e-p51-p-${run}@example.test`, password: `Pw-${randomUUID()}` };
const days = (d) => new Date(Date.now() + d * 86400000).toISOString();
const code = `C-${run}`;
let orgId, siteId, studyId, participantId, instrumentId, versionId, activityId, responseId, server, browser;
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
  const ctx = await browser.newContext({ viewport: { width, height: 950 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });
  return { page, errors };
}

async function staffSignIn(user) {
  const s = await newPage();
  await s.page.goto(`${BASE}/site360/login`, { waitUntil: "networkidle", timeout: 180000 });
  await s.page.fill('input[type="email"]', user.email);
  await s.page.fill('input[type="password"]', user.password);
  await s.page.getByRole("button", { name: /sign in/i }).first().click();
  await s.page.waitForURL(/\/site360(\/)?$/, { timeout: 60000 }).catch(() => {});
  await s.page.goto(`${BASE}/site360/participant360/follow-up`, { waitUntil: "networkidle", timeout: 120000 });
  await s.page.getByRole("heading", { name: "Corrections" }).waitFor({ timeout: 60000 });
  return s;
}

try {
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-p51-${run}`, type: "Site" }]).select("id").single(), "org").data.id;
  for (const [u, role, name] of [[coord, "Site Coordinator", "Casey Coord"], [inv, "Investigator", "Dr Pat Lee"]]) {
    u.id = must(await svc.auth.admin.createUser({ email: u.email, password: u.password, email_confirm: true }), "user").data.user.id;
    userIds.push(u.id);
    must(await svc.from("user_roles").insert([{ user_id: u.id, org_id: orgId, role, email: u.email, full_name: name, is_active: true }]), "role");
  }
  studyId = must(await svc.from("studies").insert([{ org_id: orgId, user_id: coord.id, study_id: `P51-${run}`, status: "Active", protocol: "P51 E2E", phase: "Phase II", sponsor: "E2E" }]).select("id").single(), "study").data.id;
  siteId = must(await svc.from("sites").insert([{ org_id: orgId, site_name: `E2E Site ${run}`, site_code: "101", pi_name: "Dr Pat Lee", status: "Active" }]).select("id").single(), "site").data.id;
  must(await svc.from("site_studies").insert([{ site_id: siteId, study_id: studyId, org_id: orgId, status: "Active" }]), "site study");
  must(await svc.from("study_members").insert([{ org_id: orgId, study_id: studyId, user_id: inv.id, email: inv.email, role: "Investigator", is_active: true }]), "member");
  participantId = must(await svc.from("participants").insert([{ org_id: orgId, study_id: studyId, site_id: siteId, participant_code: code,
    full_name: "Cam Correct", email: pat.email, status: "enrolled", enrolled_at: days(-10) }]).select("id").single(), "participant").data.id;
  const pu = must(await svc.auth.admin.createUser({ email: pat.email, password: pat.password, email_confirm: true }), "participant login").data.user.id;
  userIds.push(pu);
  must(await svc.from("p360_accounts").insert([{ org_id: orgId, participant_id: participantId, auth_user_id: pu, status: "active", activated_at: days(-9) }]), "account");
  instrumentId = must(await svc.from("instruments").insert([{ org_id: orgId, name: `Pain diary ${run}` }]).select("id").single(), "instrument").data.id;
  versionId = must(await svc.from("instrument_versions").insert([{ instrument_id: instrumentId, version_label: "1" }]).select("id").single(), "version").data.id;
  must(await svc.rpc("p360_apply_questionnaire", { p_version: versionId, p_q: { resourceType: "Questionnaire", item: [
    { linkId: "pain", type: "integer", required: true, text: "Pain today (0 to 10)", extension: [
      { url: "http://hl7.org/fhir/StructureDefinition/minValue", valueInteger: 0 }, { url: "http://hl7.org/fhir/StructureDefinition/maxValue", valueInteger: 10 }] },
    { linkId: "slept", type: "boolean", required: true, text: "Did you sleep well?" }] } }), "questionnaire");
  must(await svc.from("instrument_versions").update({ status: "published", published_at: new Date().toISOString() }).eq("id", versionId), "publish");
  activityId = must(await svc.from("participant_activities").insert([{ participant_id: participantId, study_id: studyId, instrument_version_id: versionId,
    activity_type: "diary", status: "completed", window_start: days(-1.2), window_end: days(-0.9), completed_at: days(-1) }]).select("id").single(), "window").data.id;
  responseId = must(await svc.from("participant_responses").insert([{ participant_id: participantId, activity_id: activityId, instrument_version_id: versionId,
    payload: { pain: 8, slept: true }, entered_at_device: days(-1), received_at_server: days(-1), submitted_offline: false }]).select("id").single(), "response").data.id;

  await startServer();
  browser = await chromium.launch({ channel: "chrome" });

  // 1. Participant: My answers > Report a mistake (pain 8 should be 3).
  const p = await newPage(420);
  await p.page.goto(`${BASE}/participant360/login`, { waitUntil: "networkidle", timeout: 120000 });
  await p.page.getByLabel("Email address").fill(pat.email);
  await p.page.getByLabel("Password", { exact: true }).fill(pat.password);
  await p.page.getByRole("button", { name: "Sign in", exact: true }).click();
  await p.page.waitForURL(`${BASE}/participant360`, { timeout: 60000 });
  // The first visit opens the "How Participant360 works" guide (Part 57); skip it before using the page (as in p360-schedules).
  { const guide = p.page.getByRole("dialog", { name: "How Participant360 works" });
    await guide.waitFor({ timeout: 15000 }).catch(() => {});
    if (await guide.isVisible().catch(() => false)) { await guide.getByRole("button", { name: "Skip" }).click(); await guide.waitFor({ state: "hidden" }); } }
  // The glass sidebar (2026-12-05): the wide layout's menu folds to an icon strip and remembers it.
  const phone = p.page.viewportSize();
  await p.page.setViewportSize({ width: 1400, height: 950 });
  const side = p.page.locator('aside[aria-label="Menu"]');
  check(await side.waitFor({ timeout: 30000 }).then(() => true, () => false), "portal shows the glass sidebar on a wide screen");
  await shot(p.page, "0a-portal-sidebar");
  const openW = (await side.boundingBox()).width;
  await side.getByRole("button", { name: "Fold menu" }).click();
  await p.page.waitForTimeout(400);
  const shutW = (await side.boundingBox()).width;
  check(shutW < openW - 100, `sidebar folds to an icon strip (${Math.round(openW)} -> ${Math.round(shutW)} px)`);
  await shot(p.page, "0b-portal-sidebar-folded");
  await p.page.reload({ waitUntil: "networkidle" });
  await p.page.waitForTimeout(400);
  check((await side.boundingBox()).width < openW - 100, "fold is remembered after a reload");
  await side.getByRole("button", { name: "Unfold menu" }).click();
  await p.page.setViewportSize(phone);
  await p.page.getByRole("button", { name: "Activities", exact: true }).click();
  await p.page.getByRole("link", { name: /My answers and corrections/ }).click();
  await p.page.waitForURL(/\/participant360\/entries/, { timeout: 60000 });
  const entry = p.page.getByTestId(`entry-${responseId}`);
  await entry.waitFor({ timeout: 60000 });
  check(await entry.getByText("8", { exact: true }).isVisible(), "participant sees their answer 8");
  await entry.getByRole("button", { name: "Report a mistake" }).click();
  const pd = p.page.getByRole("dialog", { name: "Report a mistake" });
  const send = pd.getByRole("button", { name: "Send to my study team" });
  check(await send.isDisabled(), "Send is disabled until the form is complete");
  await pd.getByLabel("Which answer is wrong?").selectOption("pain");
  await pd.getByLabel("The correct answer").fill("12");
  check(await pd.getByText("Enter a whole number from 0 to 10.").isVisible(), "an out-of-range answer is caught");
  await pd.getByLabel("The correct answer").fill("3");
  await pd.getByLabel("What happened?").fill("I tapped 8 but meant 3");
  check(await pd.getByText(/What happens next: your answer is not changed now/).isVisible(), "dialog explains what happens next");
  await shot(p.page, "1-participant-report");
  await send.click();
  await p.page.getByText("Thank you. Your request was sent to your study team.").waitFor({ timeout: 30000 });
  check(await entry.getByText("Correction waiting for your study team").waitFor({ timeout: 30000 }).then(() => true, () => false), "participant sees the request is waiting");
  check(await entry.getByText("8", { exact: true }).isVisible(), "the answer is not changed yet");

  // 2. Coordinator: sees the request, can't decide it.
  const c = await staffSignIn(coord);
  const corrRow = c.page.locator('[data-testid^="correction-"]').first();
  await corrRow.waitFor({ timeout: 60000 });
  check(await corrRow.getByText(code).isVisible(), "Corrections section lists the request");
  check(await corrRow.getByText("Waiting").isVisible(), "request shows as Waiting");
  check((await corrRow.locator("td").nth(2).innerText()).startsWith("Participant"), "request shows it was raised by the participant");
  check(await corrRow.getByRole("button", { name: "Approve" }).count() === 0, "coordinator has no Approve button");
  check(await corrRow.getByText("An Investigator or PI decides.").isVisible(), "coordinator is told an Investigator or PI decides");
  await shot(c.page, "2-coordinator-list");

  // 3. Investigator approves; the timeline shows the corrected answer and the original.
  const i = await staffSignIn(inv);
  const irow = i.page.locator('[data-testid^="correction-"]').first();
  await irow.waitFor({ timeout: 60000 });
  await irow.getByRole("button", { name: "Approve" }).click();
  const ad = i.page.getByRole("dialog", { name: "Approve correction" });
  await ad.waitFor();
  check(await ad.getByText("I tapped 8 but meant 3").isVisible(), "approve dialog shows the reason");
  check(await ad.getByText(/What happens next: the corrected answer is used from now on/).isVisible(), "approve dialog explains what happens next");
  await shot(i.page, "3-approve-dialog");
  await ad.getByRole("button", { name: "Approve", exact: true }).click();
  await i.page.getByText(`Correction approved for ${code}. The original answer is kept next to it.`).waitFor({ timeout: 30000 });
  check(await irow.getByText("Approved", { exact: true }).waitFor({ timeout: 30000 }).then(() => true, () => false), "request shows as Approved");

  await i.page.locator(`[data-testid="participant-${code}"]`).click();
  const panel = i.page.getByRole("dialog", { name: "Participant timeline" });
  const win = panel.locator(`[data-testid="window-${activityId}"]`);
  await win.waitFor({ timeout: 30000 });
  check(await win.getByText("3", { exact: true }).isVisible(), "timeline shows the corrected answer 3");
  check(await win.getByText("(corrected, was 8)").isVisible(), "timeline shows the original answer 8");
  check(await win.getByText(new RegExp(`approved by ${inv.email}`)).isVisible(), "timeline shows who approved");
  await shot(i.page, "4-timeline-corrected");

  // 4. Investigator raises a staff correction: source required; can't decide their own.
  await win.getByRole("button", { name: "Request correction" }).click();
  const rd = i.page.getByRole("dialog", { name: "Request a correction" });
  await rd.waitFor();
  const req = rd.getByRole("button", { name: "Request correction" });
  await rd.getByLabel("Correction question").selectOption("slept");
  await rd.getByLabel("Correct answer").selectOption("false");
  await rd.getByLabel("Correction reason").fill("Participant said they slept badly");
  check(await req.isDisabled(), "staff request needs a source");
  await rd.getByLabel("Correction source").fill("Phone call today 10:15, participant said they did not sleep well");
  await req.click();
  await i.page.getByText(/Correction requested\. An Investigator or PI who did not raise it decides\./).waitFor({ timeout: 30000 });
  check(await win.getByText(/Correction waiting for a decision · raised by/).waitFor({ timeout: 30000 }).then(() => true, () => false), "timeline shows the staff request waiting");
  await panel.getByRole("button", { name: "Close" }).click();
  const own = i.page.locator('[data-testid^="correction-"]').filter({ hasText: "Waiting" });
  await own.waitFor({ timeout: 30000 });
  check(await own.getByText("Another Investigator or PI decides.").isVisible(), "requester can't decide their own correction");
  await shot(i.page, "5-own-request");

  // 5. Participant sees the corrected answer.
  await p.page.reload({ waitUntil: "networkidle" });
  await entry.waitFor({ timeout: 60000 });
  check(await entry.getByText("3", { exact: true }).isVisible(), "participant now sees the corrected answer 3");
  await shot(p.page, "6-participant-after");

  const { data: orig } = await svc.from("participant_responses").select("payload").eq("id", responseId).single();
  check(orig?.payload?.pain === 8, "the original stored answer is unchanged");
  const audit = must(await svc.from("p360_audit_trail").select("action").eq("participant_id", participantId).order("sequence_no"), "audit").data.map((a) => a.action);
  check(audit.filter((a) => a === "Correction requested").length === 2 && audit.includes("Correction approved"), `audit trail: ${audit.join(", ")}`);
  const errs = [...p.errors, ...c.errors, ...i.errors];
  check(errs.length === 0, `no page errors${errs.length ? `: ${errs.join(" | ")}` : ""}`);
} catch (e) {
  console.error("E2E aborted:", e);
  for (const pg of browser ? browser.contexts().flatMap((c) => c.pages()) : []) await pg.screenshot({ path: `test-screenshots/e2e-p51-abort-${browser.contexts().indexOf(pg.context())}.png`, fullPage: true }).catch(() => {});
  failures.push(String(e?.message ?? e));
} finally {
  if (browser) await browser.close();
  if (participantId) {
    const { data: al } = await svc.from("p360_alerts").select("id").eq("participant_id", participantId);
    if (al?.length) await svc.from("p360_notifications").delete().in("alert_id", al.map((a) => a.id));
    await svc.from("p360_alerts").delete().eq("participant_id", participantId);
    for (const t of ["participant_response_corrections", "p360_audit_trail", "p360_accounts", "participant_preferences", "participant_responses", "participant_activities"]) await svc.from(t).delete().eq("participant_id", participantId);
    await svc.from("participants").delete().eq("id", participantId);
  }
  if (studyId) { await svc.from("p360_study_settings").delete().eq("study_id", studyId); await svc.from("study_members").delete().eq("study_id", studyId); }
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
