// Part 50 in a real browser (DEV Supabase only): a PI (Investigator) sets the alert owner and adds a rule; a
// participant answers "pain 9" and sees the safety message; the coordinator acknowledges and closes the alert.
// Usage: node tests/e2e/p360-alerts.mjs   (starts its own `next dev` on port 3100 with .env.dev, email off)
// Requirements (Participant360 URS, docs/participant360/validation/requirements.csv): PTP-28, PTP-29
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
const shot = (p, n) => p.screenshot({ path: `test-screenshots/e2e-p50-${n}.png`, fullPage: true });
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
const coord = { email: `e2e-p50-c-${run}@example.test`, password: `Pw-${randomUUID()}` };
const inv = { email: `e2e-p50-i-${run}@example.test`, password: `Pw-${randomUUID()}` };
const pat = { email: `e2e-p50-p-${run}@example.test`, password: `Diary${run}2026` };
const hours = (h) => new Date(Date.now() + h * 3600000).toISOString();
let orgId, siteId, studyId, participantId, instrumentId, versionId, activityId, server, browser;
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
async function page(width = 1400) {
  const ctx = await browser.newContext({ viewport: { width, height: 950 } });
  const p = await ctx.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("dialog", (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });
  return { page: p, errors };
}
async function staffSignIn(u) {
  const s = await page();
  await s.page.goto(`${BASE}/site360/login`, { waitUntil: "networkidle", timeout: 180000 });
  await s.page.fill('input[type="email"]', u.email);
  await s.page.fill('input[type="password"]', u.password);
  await s.page.getByRole("button", { name: /sign in/i }).first().click();
  await s.page.waitForURL(/\/site360(\/)?$/, { timeout: 60000 }).catch(() => {});
  return s;
}

try {
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-p50-${run}`, type: "Site" }]).select("id").single(), "org").data.id;
  for (const [u, role, name] of [[coord, "Site Coordinator", "Casey Coord"], [inv, "Investigator", "Dr Pat Lee"]]) {
    u.id = must(await svc.auth.admin.createUser({ email: u.email, password: u.password, email_confirm: true }), "user").data.user.id;
    userIds.push(u.id);
    must(await svc.from("user_roles").insert([{ user_id: u.id, org_id: orgId, role, email: u.email, full_name: name, is_active: true }]), "role");
  }
  studyId = must(await svc.from("studies").insert([{ org_id: orgId, user_id: coord.id, study_id: `P50-${run}`, status: "Active", protocol: "P50 E2E", phase: "Phase II", sponsor: "E2E" }]).select("id").single(), "study").data.id;
  siteId = must(await svc.from("sites").insert([{ org_id: orgId, site_name: `E2E Site ${run}`, site_code: "101", pi_name: "Dr Pat Lee", status: "Active" }]).select("id").single(), "site").data.id;
  must(await svc.from("site_studies").insert([{ site_id: siteId, study_id: studyId, org_id: orgId, status: "Active" }]), "site study");
  must(await svc.from("study_members").insert([{ org_id: orgId, study_id: studyId, user_id: inv.id, email: inv.email, role: "Investigator", is_active: true }]), "member");
  participantId = must(await svc.from("participants").insert([{ org_id: orgId, study_id: studyId, site_id: siteId, participant_code: `AL-${run}`,
    full_name: "Ari Alert", email: pat.email, status: "enrolled", enrolled_at: hours(-24) }]).select("id").single(), "participant").data.id;
  const pu = must(await svc.auth.admin.createUser({ email: pat.email, password: pat.password, email_confirm: true }), "participant login").data.user.id;
  userIds.push(pu);
  must(await svc.from("p360_accounts").insert([{ org_id: orgId, participant_id: participantId, auth_user_id: pu, status: "active", activated_at: hours(-20) }]), "account");
  instrumentId = must(await svc.from("instruments").insert([{ org_id: orgId, name: `Pain diary ${run}` }]).select("id").single(), "instrument").data.id;
  versionId = must(await svc.from("instrument_versions").insert([{ instrument_id: instrumentId, version_label: "1" }]).select("id").single(), "version").data.id;
  must(await svc.rpc("p360_apply_questionnaire", { p_version: versionId, p_q: { resourceType: "Questionnaire", item: [
    { linkId: "pain", type: "integer", required: true, text: "Pain today (0 to 10)", extension: [
      { url: "http://hl7.org/fhir/StructureDefinition/minValue", valueInteger: 0 }, { url: "http://hl7.org/fhir/StructureDefinition/maxValue", valueInteger: 10 }] }] } }), "questionnaire");
  must(await svc.from("instrument_versions").update({ status: "published", published_at: new Date().toISOString() }).eq("id", versionId), "publish");
  activityId = must(await svc.from("participant_activities").insert([{ participant_id: participantId, study_id: studyId, instrument_version_id: versionId,
    activity_type: "diary", status: "scheduled", window_start: hours(-1), window_end: hours(5) }]).select("id").single(), "window").data.id;

  await startServer();
  browser = await chromium.launch({ channel: "chrome" });

  // 1. Investigator: owner and backup, then a rule "pain 8 or higher, urgent".
  const i = await staffSignIn(inv);
  await i.page.getByRole("button", { name: "Safety alerts", exact: true }).click();
  await i.page.waitForURL(/\/participant360\/alerts/, { timeout: 60000 });
  await i.page.getByRole("heading", { name: "Safety alerts" }).waitFor({ timeout: 60000 });
  check(await i.page.getByText(/No alert owner is set for this study/).isVisible(), "warns when no owner is set");
  await i.page.getByRole("button", { name: "Change" }).click();
  await i.page.getByLabel("Alert owner").selectOption(coord.id);
  await i.page.getByLabel("Backup").selectOption(inv.id);
  await i.page.getByRole("button", { name: "Save settings" }).click();
  await i.page.getByText("Alert settings saved.").waitFor({ timeout: 30000 });
  await i.page.getByRole("button", { name: "Add rule" }).click();
  const rd = i.page.getByRole("dialog", { name: "Add alert rule" });
  await rd.getByLabel("Rule questionnaire").selectOption(versionId);
  await rd.getByLabel("Rule question", { exact: true }).selectOption("pain");
  await rd.getByLabel("Rule test").selectOption(">=");
  await rd.getByLabel("Rule value").fill("8");
  await rd.getByLabel("Rule name").fill("Severe pain (8 or more)");
  const addBtn = rd.getByRole("button", { name: "Add rule" });
  check(await addBtn.isDisabled(), "Add rule needs a reason");
  await rd.getByLabel("Rule reason").fill("Protocol section 8.3");
  await shot(i.page, "1-rule");
  await addBtn.click();
  await i.page.getByText("Alert rule added.").waitFor({ timeout: 30000 });
  check(await i.page.getByText("Severe pain (8 or more)").first().isVisible(), "the rule is listed");

  // 2. Participant answers 9 and sees the safety message.
  const p = await page(420);
  await p.page.goto(`${BASE}/participant360/login`, { waitUntil: "networkidle", timeout: 120000 });
  await p.page.getByLabel("Email address").fill(pat.email);
  await p.page.getByLabel("Password", { exact: true }).fill(pat.password);
  await p.page.getByRole("button", { name: "Sign in", exact: true }).click();
  await p.page.waitForURL(`${BASE}/participant360`, { timeout: 60000 });
  await p.page.goto(`${BASE}/participant360/diary?activity=${activityId}`, { waitUntil: "networkidle", timeout: 120000 });
  await p.page.getByLabel("Pain today (0 to 10)").fill("9");
  await p.page.getByRole("button", { name: "Next", exact: true }).click();
  await p.page.getByRole("button", { name: "Send my answers" }).click();
  await p.page.getByTestId("safety-message").waitFor({ timeout: 60000 });
  check(await p.page.getByText(/In an emergency, call your local emergency number/).isVisible(), "participant sees the safety message");
  await shot(p.page, "2-participant-message");

  // 3. Coordinator: the alert with the answer; acknowledge, then close with outcome and note.
  const c = await staffSignIn(coord);
  await c.page.goto(`${BASE}/site360/participant360/alerts`, { waitUntil: "networkidle", timeout: 120000 });
  const row = c.page.locator('[data-testid^="alert-"]').first();
  await row.waitFor({ timeout: 60000 });
  check(await row.getByText("Urgent").isVisible() && await row.getByText(`AL-${run}`).isVisible(), "the urgent alert is listed with the participant code");
  check(await row.getByText("9", { exact: true }).isVisible(), "staff see the answer (9)");
  check(await row.getByText("Not acknowledged").isVisible(), "shows not acknowledged");
  await shot(c.page, "3-open-alert");
  await row.getByRole("button", { name: "Acknowledge" }).click();
  await c.page.getByText(/Alert acknowledged for/).waitFor({ timeout: 30000 });
  await c.page.locator('[data-testid^="alert-"]').first().getByRole("button", { name: "Close" }).click();
  const cd = c.page.getByRole("dialog", { name: "Close safety alert" });
  const closeBtn = cd.getByRole("button", { name: "Close alert" });
  await cd.getByLabel("Outcome").selectOption("advice");
  check(await closeBtn.isDisabled(), "closing needs a note");
  await cd.getByLabel("Close note").fill("Called participant, advised paracetamol and to call if worse");
  await closeBtn.click();
  await c.page.getByText(/Alert closed for/).waitFor({ timeout: 30000 });
  check(await c.page.getByText("No open alerts").isVisible(), "no open alerts left");
  await shot(c.page, "4-closed");

  const { data: n } = await svc.from("p360_notifications").select("recipient_email, kind").eq("org_id", orgId);
  check((n ?? []).some((x) => x.kind === "new" && x.recipient_email === coord.email), "the owner's email was queued");
  const audit = must(await svc.from("p360_audit_trail").select("action").eq("participant_id", participantId), "audit").data.map((a) => a.action);
  check(["Safety alert raised", "Safety alert acknowledged", "Safety alert closed"].every((x) => audit.includes(x)), `audit trail: ${audit.join(", ")}`);
  const errs = [...i.errors, ...p.errors, ...c.errors];
  check(errs.length === 0, `no page errors${errs.length ? `: ${errs.join(" | ")}` : ""}`);
} catch (e) {
  console.error("E2E aborted:", e);
  failures.push(String(e?.message ?? e));
} finally {
  if (browser) await browser.close();
  if (participantId) {
    const { data: al } = await svc.from("p360_alerts").select("id").eq("participant_id", participantId);
    if (al?.length) await svc.from("p360_notifications").delete().in("alert_id", al.map((a) => a.id));
    await svc.from("p360_alerts").delete().eq("participant_id", participantId);
    for (const t of ["p360_audit_trail", "p360_accounts", "participant_preferences", "participant_responses", "participant_activities"]) await svc.from(t).delete().eq("participant_id", participantId);
    await svc.from("participants").delete().eq("id", participantId);
  }
  if (studyId) { await svc.from("p360_alert_rules").delete().eq("study_id", studyId); await svc.from("p360_alert_settings").delete().eq("study_id", studyId); await svc.from("study_members").delete().eq("study_id", studyId); }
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
