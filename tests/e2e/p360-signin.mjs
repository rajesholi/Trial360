// Part 45 (docs/part45-plan.md): Participant360 sign-in in a real browser, DEV Supabase only.
// A Site360 coordinator invites an Enrolled participant; the participant sets a password from the link, completes a
// diary entry, is sent to sign-in when signed out, signs in, resets the password from a recovery link, signs in again.
// Usage: node tests/e2e/p360-signin.mjs   (starts its own `next dev` on port 3100 with .env.dev and email off)
// Requirements (Participant360 URS, docs/participant360/validation/requirements.csv): PTP-01, PTP-02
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
const shot = (p, n) => p.screenshot({ path: `test-screenshots/e2e-p360-${n}.png`, fullPage: true });
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
const coord = { email: `e2e-p360-c-${run}@example.test`, password: `Pw-${randomUUID()}` };
const patientEmail = `e2e-p360-p-${run}@example.test`;
const pw1 = `Diary${run}2026`;
const pw2 = `Reset${run}2027`;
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

async function newPage(width = 420) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });
  return { page, errors, ctx };
}

try {
  // Setup: a Site organisation, coordinator, study, site, an Enrolled participant, a one-question diary and an open window.
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-p360-${run}`, type: "Site" }]).select("id").single(), "org").data.id;
  coord.id = must(await svc.auth.admin.createUser({ email: coord.email, password: coord.password, email_confirm: true }), "user").data.user.id;
  userIds.push(coord.id);
  must(await svc.from("user_roles").insert([{ user_id: coord.id, org_id: orgId, role: "Site Coordinator", email: coord.email, full_name: "Casey Coord", is_active: true }]), "role");
  studyId = must(await svc.from("studies").insert([{ org_id: orgId, user_id: coord.id, study_id: `E2P-${run}`, status: "Active", protocol: "P360 E2E", phase: "Phase II", sponsor: "E2E" }]).select("id").single(), "study").data.id;
  siteId = must(await svc.from("sites").insert([{ org_id: orgId, site_name: `E2E Site ${run}`, site_code: "101", pi_name: "Dr Pat Lee", status: "Active" }]).select("id").single(), "site").data.id;
  must(await svc.from("site_studies").insert([{ site_id: siteId, study_id: studyId, org_id: orgId, status: "Active" }]), "site study");
  participantId = must(await svc.from("participants").insert([{ org_id: orgId, study_id: studyId, site_id: siteId, participant_code: `P-${run}`,
    full_name: "Dana Tester", email: patientEmail, status: "Enrolled", enrolled_at: new Date(Date.now() - 86400000).toISOString() }]).select("id").single(), "participant").data.id;
  instrumentId = must(await svc.from("instruments").insert([{ org_id: orgId, name: `E2E diary ${run}` }]).select("id").single(), "instrument").data.id;
  // Part 46: the questions are a published FHIR Questionnaire.
  versionId = must(await svc.from("instrument_versions").insert([{ instrument_id: instrumentId, version_label: "1" }]).select("id").single(), "version").data.id;
  must(await svc.rpc("p360_apply_questionnaire", { p_version: versionId, p_q: { resourceType: "Questionnaire", status: "draft", item: [
    { linkId: "sbp", type: "integer", required: true, text: "Systolic blood pressure today", extension: [
      { url: "http://hl7.org/fhir/StructureDefinition/minValue", valueInteger: 60 }, { url: "http://hl7.org/fhir/StructureDefinition/maxValue", valueInteger: 250 }] }] } }), "questionnaire");
  must(await svc.from("instrument_versions").update({ status: "published", published_at: new Date().toISOString() }).eq("id", versionId), "publish");
  activityId = must(await svc.from("participant_activities").insert([{ participant_id: participantId, study_id: studyId, instrument_version_id: versionId,
    activity_type: "diary", status: "due", window_start: new Date(Date.now() - 3600000).toISOString(), window_end: new Date(Date.now() + 86400000).toISOString() }]).select("id").single(), "activity").data.id;

  await startServer();
  browser = await chromium.launch({ channel: "chrome" });

  // 1. Signed out: the portal sends you to sign-in.
  const anon = await newPage();
  await anon.page.goto(`${BASE}/participant360`, { waitUntil: "networkidle", timeout: 180000 });
  await anon.page.waitForURL(/\/participant360\/login/, { timeout: 60000 });
  check(anon.page.url().includes("/participant360/login"), "signed-out visitor is sent to the sign-in page");
  await anon.page.getByRole("button", { name: "Español" }).click();
  check(await anon.page.getByRole("heading", { name: "Inicie sesión en su portal del estudio" }).isVisible(), "sign-in page switches to Spanish");
  await anon.page.getByRole("button", { name: "English" }).click();
  await shot(anon.page, "1-login");

  // 2. Coordinator invites the participant from Site360.
  const c = await newPage(1500);
  await c.page.goto(`${BASE}/site360/login`, { waitUntil: "networkidle", timeout: 180000 });
  await c.page.fill('input[type="email"]', coord.email);
  await c.page.fill('input[type="password"]', coord.password);
  await c.page.getByRole("button", { name: /sign in/i }).first().click();
  await c.page.waitForURL(/\/site360(\/)?$/, { timeout: 60000 }).catch(() => {});
  await c.page.getByRole("button", { name: "Participants" }).first().click();
  const row = c.page.locator("tr", { hasText: `P-${run}` });
  await row.waitFor({ timeout: 60000 });
  check(await row.getByText("Not invited").isVisible(), "Site360 shows Not invited");
  await row.getByRole("button", { name: "Invite" }).click();
  await c.page.getByRole("dialog", { name: "Invite to Participant360" }).waitFor();
  check(await c.page.getByText(/What happens next: the participant gets a link/).isVisible(), "invite dialog explains what happens next");
  await shot(c.page, "2-invite-dialog");
  await c.page.getByRole("button", { name: "Send invite" }).click();
  const linkBox = c.page.getByLabel("Invite link");
  await linkBox.waitFor({ timeout: 60000 });
  const link = await linkBox.inputValue();
  check(link.includes("/participant360/activate?token="), "email is off, so the dialog offers the link for hand-over");
  await c.page.getByRole("button", { name: "Done" }).click();
  await row.getByText("Invited").waitFor({ timeout: 30000 });
  check(await row.getByRole("button", { name: "Resend invite" }).isVisible(), "status changes to Invited with Resend");
  await shot(c.page, "3-site360-invited");

  // 3. Participant sets a password from the link and lands in the portal.
  const p = await newPage();
  await p.page.goto(link.replace(/^https?:\/\/[^/]+/, BASE), { waitUntil: "networkidle", timeout: 180000 });
  await p.page.getByText("Hello Dana.").waitFor({ timeout: 60000 });
  check(!p.page.url().includes("token="), "the token is removed from the address bar");
  check(await p.page.getByText(/e•••@example\.test/).isVisible(), "activation page shows the masked email");
  const create = p.page.getByRole("button", { name: "Create my account" });
  await p.page.getByLabel("New password").fill("short");
  check(await create.isDisabled(), "Create is disabled until the password rules are met");
  await p.page.getByLabel("New password").fill(pw1);
  await p.page.getByLabel("Type the password again").fill(pw1);
  await shot(p.page, "4-activate");
  await create.click();
  await p.page.waitForURL(/\/participant360(\/login.*)?$/, { timeout: 60000 }).catch(async () => {
    await shot(p.page, "4b-activate-stuck");
    const alert = await p.page.getByRole("alert").allInnerTexts().catch(() => []);
    throw new Error(`activation did not leave the page (url ${p.page.url()}; message: ${alert.join(" | ") || "none"})`);
  });
  if (p.page.url().includes("/login")) throw new Error(`activation went to sign-in instead of the portal: ${p.page.url()}`);
  await p.page.getByText(`P-${run}`).first().waitFor({ timeout: 60000 }).catch(() => {});
  check(p.page.url() === `${BASE}/participant360`, "participant lands in the portal after activation");
  await shot(p.page, "5-portal");

  // 4. Diary: open the due entry, answer, submit; the server records it in the window.
  await p.page.goto(`${BASE}/participant360/diary?activity=${activityId}`, { waitUntil: "networkidle", timeout: 120000 });
  await p.page.getByText("Systolic blood pressure today").first().waitFor({ timeout: 60000 });
  await p.page.getByLabel("Systolic blood pressure today").fill("132");
  await p.page.getByRole("button", { name: "Next", exact: true }).click();
  await p.page.getByRole("button", { name: "Send my answers" }).click();
  await p.page.getByText("Thank you. Your answers were sent.").waitFor({ timeout: 60000 });
  const resp = must(await svc.from("participant_responses").select("window_evaluation_result, clock_integrity_status, payload").eq("activity_id", activityId).single(), "response").data;
  check(resp.window_evaluation_result === "in_window" && resp.clock_integrity_status === "consistent", `server checked the entry (${resp.window_evaluation_result}, ${resp.clock_integrity_status})`);
  await shot(p.page, "6-diary-done");
  await p.ctx.close();

  // 5. Sign in with the password.
  const s = await newPage();
  await s.page.goto(`${BASE}/participant360/login`, { waitUntil: "networkidle", timeout: 120000 });
  const signIn = s.page.getByRole("button", { name: "Sign in", exact: true });
  check(await signIn.isDisabled(), "Sign in is disabled until an email is entered");
  await s.page.getByLabel("Email address").fill(patientEmail);
  await s.page.getByLabel("Password", { exact: true }).fill("wrong-password-1");
  await signIn.click();
  await s.page.getByText(/That email and password do not match/).waitFor({ timeout: 30000 });
  check(true, "a wrong password shows a plain message");
  await s.page.getByLabel("Password", { exact: true }).fill(pw1);
  await signIn.click();
  await s.page.waitForURL(`${BASE}/participant360`, { timeout: 60000 });
  check(true, "participant signs in with email and password");
  await s.ctx.close();

  // 6. Forgot password: the link sends a generic message; the recovery link opens the reset page.
  const f = await newPage();
  await f.page.goto(`${BASE}/participant360/login`, { waitUntil: "networkidle", timeout: 120000 });
  await f.page.getByRole("button", { name: "Forgot password?" }).click();
  check(await f.page.getByText(/What happens next: we email you a link to choose a new password/).isVisible(), "forgot-password explains what happens next");
  const { data: rec, error: recErr } = await svc.auth.admin.generateLink({ type: "recovery", email: patientEmail, options: { redirectTo: `${BASE}/participant360/reset` } });
  if (recErr) throw recErr;
  await f.page.goto(rec.properties.action_link, { waitUntil: "networkidle", timeout: 120000 });
  await f.page.waitForURL(/\/participant360\/reset/, { timeout: 60000 });
  await f.page.getByLabel("New password").waitFor({ timeout: 60000 });
  await f.page.getByLabel("New password").fill(pw2);
  await f.page.getByLabel("Type the password again").fill(pw2);
  await shot(f.page, "7-reset");
  await f.page.getByRole("button", { name: "Save new password" }).click();
  await f.page.waitForURL(/\/participant360\/login\?reset=1/, { timeout: 60000 });
  const confirmed = await f.page.getByText("Your password has been changed.", { exact: false }).waitFor({ timeout: 15000 }).then(() => true, () => false);
  await shot(f.page, "8-after-reset");
  check(confirmed, "reset returns to sign-in with a confirmation");
  await f.page.getByLabel("Email address").fill(patientEmail);
  await f.page.getByLabel("Password", { exact: true }).fill(pw2);
  await f.page.getByRole("button", { name: "Sign in", exact: true }).click();
  await f.page.waitForURL(`${BASE}/participant360`, { timeout: 60000 });
  check(true, "participant signs in with the new password");

  // 7. Audit trail and page errors.
  const audit = must(await svc.from("p360_audit_trail").select("action").eq("participant_id", participantId).order("sequence_no"), "audit").data.map((a) => a.action);
  check(JSON.stringify(audit) === JSON.stringify(["Invite sent", "Account activated", "Diary answer received", "Password reset"]), `audit trail: ${audit.join(", ")}`);
  const allErrors = [...anon.errors, ...c.errors, ...p.errors, ...s.errors, ...f.errors];
  check(allErrors.length === 0, `no page errors${allErrors.length ? `: ${allErrors.join(" | ")}` : ""}`);
} catch (e) {
  console.error("E2E aborted:", e);
  failures.push(String(e?.message ?? e));
} finally {
  if (browser) await browser.close();
  if (participantId) {
    await svc.from("p360_audit_trail").delete().eq("participant_id", participantId);
    await svc.from("p360_invites").delete().eq("participant_id", participantId);
    const { data: acct } = await svc.from("p360_accounts").select("auth_user_id").eq("participant_id", participantId).maybeSingle();
    if (acct?.auth_user_id) userIds.push(acct.auth_user_id);
    await svc.from("p360_accounts").delete().eq("participant_id", participantId);
    await svc.from("participant_responses").delete().eq("participant_id", participantId);
    await svc.from("participant_activities").delete().eq("participant_id", participantId);
    await svc.from("participants").delete().eq("id", participantId);
  }
  if (versionId) { await svc.from("instrument_items").delete().eq("instrument_version_id", versionId); await svc.from("instrument_versions").delete().eq("id", versionId); }
  if (instrumentId) await svc.from("instruments").delete().eq("id", instrumentId);
  if (siteId) { await svc.from("site_studies").delete().eq("site_id", siteId); await svc.from("sites").delete().eq("id", siteId); }
  if (studyId) await svc.from("studies").delete().eq("id", studyId);
  if (orgId) await svc.from("user_roles").delete().eq("org_id", orgId);
  for (const id of userIds) await svc.auth.admin.deleteUser(id);
  if (orgId) await svc.from("organizations").delete().eq("id", orgId);
  // Windows: kill the whole process tree first; killing the outer shell alone leaves `next dev` running on the port.
  if (server) { if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(server.pid), "/T", "/F"], { shell: true }); else server.kill(); }
  console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL PASSED");
  process.exit(failures.length ? 1 : 0);
}
