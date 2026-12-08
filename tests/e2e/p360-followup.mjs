// Part 48: Participant360 follow-up in a real browser (DEV Supabase only). A coordinator sees the missed-entry queue
// and the PI flag, records a follow-up, opens the participant timeline; a PI records a review that clears the flag.
// Usage: node tests/e2e/p360-followup.mjs   (starts its own `next dev` on port 3100 with .env.dev)
// Requirements (Participant360 URS, docs/participant360/validation/requirements.csv): PTP-19, PTP-22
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
const shot = (p, n) => p.screenshot({ path: `test-screenshots/e2e-p48-${n}.png`, fullPage: true });
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
const coord = { email: `e2e-p48-c-${run}@example.test`, password: `Pw-${randomUUID()}` };
const pi = { email: `e2e-p48-pi-${run}@example.test`, password: `Pw-${randomUUID()}` };
const days = (d) => new Date(Date.now() + d * 86400000).toISOString();
let orgId, siteId, studyId, participantId, instrumentId, versionId, server, browser;
const userIds = [];
const activityIds = [];

function startServer() {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, SUPABASE_SERVICE_ROLE_KEY: process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, PORT: String(PORT), RESEND_API_KEY: "" };
    server = spawn("npx", ["next", "dev", "-p", String(PORT)], { env, shell: true });
    const timer = setTimeout(() => reject(new Error("server start timeout")), 180000);
    server.stdout.on("data", (d) => { if (/Ready|ready in|Local:/i.test(String(d))) { clearTimeout(timer); resolve(); } });
    server.stderr.on("data", (d) => process.stderr.write(String(d).slice(0, 300)));
  });
}

async function signIn(user) {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 950 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });
  await page.goto(`${BASE}/site360/login`, { waitUntil: "networkidle", timeout: 180000 });
  await page.fill('input[type="email"]', user.email);
  await page.fill('input[type="password"]', user.password);
  await page.getByRole("button", { name: /sign in/i }).first().click();
  await page.waitForURL(/\/site360(\/)?$/, { timeout: 60000 }).catch(() => {});
  return { page, errors };
}

try {
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-p48-${run}`, type: "Site" }]).select("id").single(), "org").data.id;
  for (const [u, role, name] of [[coord, "Site Coordinator", "Casey Coord"], [pi, "Investigator", "Dr Pat Lee"]]) {
    u.id = must(await svc.auth.admin.createUser({ email: u.email, password: u.password, email_confirm: true }), "user").data.user.id;
    userIds.push(u.id);
    must(await svc.from("user_roles").insert([{ user_id: u.id, org_id: orgId, role, email: u.email, full_name: name, is_active: true }]), "role");
  }
  studyId = must(await svc.from("studies").insert([{ org_id: orgId, user_id: coord.id, study_id: `P48-${run}`, status: "Active", protocol: "P48 E2E", phase: "Phase II", sponsor: "E2E" }]).select("id").single(), "study").data.id;
  siteId = must(await svc.from("sites").insert([{ org_id: orgId, site_name: `E2E Site ${run}`, site_code: "101", pi_name: "Dr Pat Lee", status: "Active" }]).select("id").single(), "site").data.id;
  must(await svc.from("site_studies").insert([{ site_id: siteId, study_id: studyId, org_id: orgId, status: "Active" }]), "site study");
  // Site360: an Investigator sees a study through study membership (keyed by the study id).
  must(await svc.from("study_members").insert([{ org_id: orgId, study_id: studyId, user_id: pi.id, email: pi.email, role: "Investigator", is_active: true }]), "member");
  participantId = must(await svc.from("participants").insert([{ org_id: orgId, study_id: studyId, site_id: siteId, participant_code: `D-${run}`,
    full_name: "Dana Diary", email: `e2e-p48-p-${run}@example.test`, status: "enrolled", enrolled_at: days(-6) }]).select("id").single(), "participant").data.id;
  instrumentId = must(await svc.from("instruments").insert([{ org_id: orgId, name: `Evening diary ${run}` }]).select("id").single(), "instrument").data.id;
  versionId = must(await svc.from("instrument_versions").insert([{ instrument_id: instrumentId, version_label: "1" }]).select("id").single(), "version").data.id;
  must(await svc.rpc("p360_apply_questionnaire", { p_version: versionId, p_q: { resourceType: "Questionnaire", item: [
    { linkId: "ok", type: "boolean", required: true, text: "Did you take your medicine?" }] } }), "questionnaire");
  must(await svc.from("instrument_versions").update({ status: "published", published_at: new Date().toISOString() }).eq("id", versionId), "publish");
  // Day -5 done, then three missed: a PI flag and three entries to follow up.
  for (const [d, status] of [[-5, "completed"], [-4, "missing"], [-3, "missing"], [-2, "missing"]]) {
    const a = must(await svc.from("participant_activities").insert([{ participant_id: participantId, study_id: studyId, instrument_version_id: versionId,
      activity_type: "diary", status, window_start: days(d), window_end: days(d + 0.25), missing_at: status === "missing" ? days(d + 0.3) : null,
      completed_at: status === "completed" ? days(d + 0.1) : null }]).select("id").single(), "window").data.id;
    activityIds.push(a);
    if (status === "completed") must(await svc.from("participant_responses").insert([{ participant_id: participantId, activity_id: a, instrument_version_id: versionId,
      payload: { ok: true }, entered_at_device: days(d + 0.1), received_at_server: days(d + 0.1), submitted_offline: false }]), "response");
  }

  await startServer();
  browser = await chromium.launch({ channel: "chrome" });

  // Coordinator: sidebar link, queue, record a follow-up.
  const c = await signIn(coord);
  await c.page.getByRole("button", { name: "Diaries" }).click();
  await c.page.waitForURL(/\/site360\/participant360\/follow-up/, { timeout: 60000 });
  await c.page.getByRole("heading", { name: "Diaries" }).waitFor({ timeout: 60000 });
  await c.page.locator(`[data-testid="queue-${activityIds[1]}"]`).waitFor({ timeout: 60000 });
  check(await c.page.locator('[data-testid^="queue-"]').count() === 3, "queue lists the 3 missed entries");
  const row = c.page.locator(`[data-testid="participant-D-${run}"]`);
  check(await row.getByText("3 in a row: PI review").isVisible(), "participant is flagged for PI review");
  check(await row.getByText("1 of 4").isVisible(), "completion shows 1 of 4");
  await shot(c.page, "1-queue");

  await c.page.locator(`[data-testid="queue-${activityIds[1]}"]`).getByRole("button", { name: "Record follow-up" }).click();
  const dlg = c.page.getByRole("dialog", { name: "Record follow-up" });
  await dlg.waitFor();
  const save = dlg.getByRole("button", { name: "Save follow-up" });
  check(await save.isDisabled(), "Save is disabled until reason and contact are chosen");
  await dlg.getByLabel("Reason").selectOption("technical");
  await dlg.getByLabel("Contact method").selectOption("unreachable");
  check(await save.isDisabled(), "'Could not reach them' needs a note");
  await dlg.getByLabel("Note").fill("Called twice, voicemail left");
  check(await dlg.getByText(/What happens next: the entry stays recorded as missed/).isVisible(), "dialog explains what happens next");
  await shot(c.page, "2-followup-dialog");
  await save.click();
  await c.page.getByText(`Follow-up recorded for D-${run}.`).waitFor({ timeout: 30000 });
  check(await c.page.locator('[data-testid^="queue-"]').count() === 2, "the entry leaves the queue");

  // Timeline: answers and the follow-up note; a coordinator can't record the PI review.
  await row.click();
  const panel = c.page.getByRole("dialog", { name: "Participant timeline" });
  await panel.waitFor();
  await panel.locator(`[data-testid="window-${activityIds[0]}"]`).waitFor({ timeout: 30000 });
  check(await panel.getByText("Did you take your medicine?").isVisible(), "timeline shows the question");
  check(await panel.locator(`[data-testid="window-${activityIds[0]}"]`).getByText("Yes", { exact: true }).isVisible(), "timeline shows the answer as Yes");
  check(await panel.getByText(/Technical problem · Could not reach them: Called twice/).isVisible(), "timeline shows the follow-up note");
  check(await panel.getByText("An Investigator or PI records the review.").isVisible(), "coordinator is told a PI records the review");
  await shot(c.page, "3-timeline");

  // PI: records the review; the flag clears.
  const p = await signIn(pi);
  await p.page.goto(`${BASE}/site360/participant360/follow-up`, { waitUntil: "networkidle", timeout: 120000 });
  const prow = p.page.locator(`[data-testid="participant-D-${run}"]`);
  await prow.waitFor({ timeout: 60000 });
  await prow.click();
  const ppanel = p.page.getByRole("dialog", { name: "Participant timeline" });
  await ppanel.getByRole("button", { name: "Record PI review" }).click();
  const saveReview = ppanel.getByRole("button", { name: "Save review" });
  check(await saveReview.isDisabled(), "review needs a note");
  await ppanel.getByLabel("Review note").fill("Spoke with participant, phone replaced, continue");
  await saveReview.click();
  await p.page.getByText(/PI review recorded/).waitFor({ timeout: 30000 });
  check(await ppanel.getByText("Spoke with participant, phone replaced, continue").isVisible(), "the review shows on the timeline");
  await ppanel.getByRole("button", { name: "Close" }).click();
  check(await prow.getByText("3 in a row: PI review").count() === 0, "the PI flag is cleared");
  await shot(p.page, "4-after-review");

  const audit = must(await svc.from("p360_audit_trail").select("action").eq("participant_id", participantId).order("sequence_no"), "audit").data.map((a) => a.action);
  check(audit.includes("Missed entry followed up") && audit.includes("PI review recorded"), `audit trail: ${audit.join(", ")}`);
  const errs = [...c.errors, ...p.errors];
  check(errs.length === 0, `no page errors${errs.length ? `: ${errs.join(" | ")}` : ""}`);
} catch (e) {
  console.error("E2E aborted:", e);
  failures.push(String(e?.message ?? e));
} finally {
  if (browser) await browser.close();
  if (participantId) {
    for (const t of ["p360_followups", "p360_pi_reviews", "p360_audit_trail", "participant_responses", "participant_activities"]) await svc.from(t).delete().eq("participant_id", participantId);
    await svc.from("participants").delete().eq("id", participantId);
  }
  if (studyId) await svc.from("study_members").delete().eq("study_id", studyId);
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
