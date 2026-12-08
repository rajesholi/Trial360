// Part 49 in a real browser (DEV Supabase only): a coordinator types in a paper diary for a missed entry (its
// suggested deviation is withdrawn), confirms another suggested deviation, and the timeline shows "Entered by site".
// Usage: node tests/e2e/p360-site-entry.mjs   (starts its own `next dev` on port 3100 with .env.dev)
// Requirements (Participant360 URS, docs/participant360/validation/requirements.csv): PTP-23, PTP-24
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
const shot = (p, n) => p.screenshot({ path: `test-screenshots/e2e-p49-${n}.png`, fullPage: true });
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
const coord = { email: `e2e-p49-c-${run}@example.test`, password: `Pw-${randomUUID()}` };
const hours = (h) => new Date(Date.now() + h * 3600000).toISOString();
let orgId, siteId, studyId, participantId, instrumentId, versionId, scheduleId, server, browser;
const userIds = [];
const acts = [];

function startServer() {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, SUPABASE_SERVICE_ROLE_KEY: process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, PORT: String(PORT), RESEND_API_KEY: "" };
    server = spawn("npx", ["next", "dev", "-p", String(PORT)], { env, shell: true });
    const timer = setTimeout(() => reject(new Error("server start timeout")), 180000);
    server.stdout.on("data", (d) => { if (/Ready|ready in|Local:/i.test(String(d))) { clearTimeout(timer); resolve(); } });
    server.stderr.on("data", (d) => process.stderr.write(String(d).slice(0, 300)));
  });
}

try {
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-p49-${run}`, type: "Site" }]).select("id").single(), "org").data.id;
  coord.id = must(await svc.auth.admin.createUser({ email: coord.email, password: coord.password, email_confirm: true }), "user").data.user.id;
  userIds.push(coord.id);
  must(await svc.from("user_roles").insert([{ user_id: coord.id, org_id: orgId, role: "Site Coordinator", email: coord.email, full_name: "Casey Coord", is_active: true }]), "role");
  studyId = must(await svc.from("studies").insert([{ org_id: orgId, user_id: coord.id, study_id: `P49-${run}`, status: "Active", protocol: "P49 E2E", phase: "Phase II", sponsor: "E2E" }]).select("id").single(), "study").data.id;
  siteId = must(await svc.from("sites").insert([{ org_id: orgId, site_name: `E2E Site ${run}`, site_code: "101", pi_name: "Dr Pat Lee", status: "Active" }]).select("id").single(), "site").data.id;
  must(await svc.from("site_studies").insert([{ site_id: siteId, study_id: studyId, org_id: orgId, status: "Active" }]), "site study");
  participantId = must(await svc.from("participants").insert([{ org_id: orgId, study_id: studyId, site_id: siteId, participant_code: `E-${run}`,
    full_name: "Eli Endpoint", email: `e2e-p49-p-${run}@example.test`, status: "enrolled", enrolled_at: hours(-100) }]).select("id").single(), "participant").data.id;
  instrumentId = must(await svc.from("instruments").insert([{ org_id: orgId, name: `Endpoint diary ${run}` }]).select("id").single(), "instrument").data.id;
  versionId = must(await svc.from("instrument_versions").insert([{ instrument_id: instrumentId, version_label: "1" }]).select("id").single(), "version").data.id;
  must(await svc.rpc("p360_apply_questionnaire", { p_version: versionId, p_q: { resourceType: "Questionnaire", item: [
    { linkId: "ok", type: "boolean", required: true, text: "Did you take your medicine?" }] } }), "questionnaire");
  must(await svc.from("instrument_versions").update({ status: "published", published_at: new Date().toISOString() }).eq("id", versionId), "publish");
  scheduleId = must(await svc.from("study_instrument_config").insert([{ org_id: orgId, study_id: studyId, instrument_version_id: versionId,
    frequency: "daily", repeat_every_days: 1, occurrences: 5, start_day: 0, open_time: "00:00", window_hours: 6, default_timezone: "UTC",
    status: "draft", active: false, missed_is_deviation: true }]).select("id").single(), "schedule").data.id;
  for (const [s, e] of [[-54, -48], [-30, -24]]) {
    acts.push(must(await svc.from("participant_activities").insert([{ participant_id: participantId, study_id: studyId, instrument_version_id: versionId,
      activity_type: "diary", status: "scheduled", window_start: hours(s), window_end: hours(e), schedule_id: scheduleId }]).select("id").single(), "window").data.id);
  }
  must(await svc.rpc("p360_close_windows", { p_participant: participantId }), "close windows"); // both missed: two suggestions

  await startServer();
  browser = await chromium.launch({ channel: "chrome" });
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });
  await page.goto(`${BASE}/site360/login`, { waitUntil: "networkidle", timeout: 180000 });
  await page.fill('input[type="email"]', coord.email);
  await page.fill('input[type="password"]', coord.password);
  await page.getByRole("button", { name: /sign in/i }).first().click();
  await page.waitForURL(/\/site360(\/)?$/, { timeout: 60000 }).catch(() => {});
  await page.goto(`${BASE}/site360/participant360/follow-up`, { waitUntil: "networkidle", timeout: 120000 });
  await page.getByRole("heading", { name: "Suggested protocol deviations" }).waitFor({ timeout: 60000 });
  check(await page.locator('[data-testid^="suggestion-"]').count() === 2, "two suggested deviations are listed");
  await shot(page, "1-suggestions");

  // Paper diary for the older missed window.
  await page.locator(`[data-testid="queue-${acts[0]}"]`).getByRole("button", { name: "Enter answers" }).click();
  const dlg = page.getByRole("dialog", { name: "Enter answers for the participant" });
  await dlg.waitFor();
  await dlg.getByText("Did you take your medicine?").waitFor({ timeout: 30000 });
  await dlg.getByLabel("Source").selectOption("paper");
  await dlg.getByLabel("Entry note").fill("Paper diary page 1, brought to visit");
  check(await dlg.getByText(/What happens next: the answers are saved as entered by site/).isVisible(), "dialog explains what happens next");
  await dlg.getByRole("radio", { name: "Yes" }).click();
  await dlg.getByRole("button", { name: "Next" }).click();
  await shot(page, "2-entry-review");
  await dlg.getByRole("button", { name: "Save entry" }).click();
  await page.getByText(`Answers entered for E-${run}.`).waitFor({ timeout: 30000 });
  check(await page.locator(`[data-testid="queue-${acts[0]}"]`).count() === 0, "the entry leaves the follow-up queue");
  check(await page.locator('[data-testid^="suggestion-"]').count() === 1, "its suggested deviation is withdrawn");

  // Confirm the other suggestion.
  await page.locator('[data-testid^="suggestion-"]').first().getByRole("button", { name: "Confirm" }).click();
  const conf = page.getByRole("dialog", { name: "Confirm protocol deviation" });
  await conf.getByLabel("Decision reason").fill("Primary endpoint diary missed");
  await conf.getByRole("button", { name: "Confirm deviation" }).click();
  await page.getByText(/Deviation confirmed for/).waitFor({ timeout: 30000 });
  check(await page.locator('[data-testid^="suggestion-"]').count() === 0, "no suggestions left");

  // Timeline.
  await page.locator(`[data-testid="participant-E-${run}"]`).click();
  const panel = page.getByRole("dialog", { name: "Participant timeline" });
  await panel.locator(`[data-testid="window-${acts[0]}"]`).waitFor({ timeout: 30000 });
  const w0 = panel.locator(`[data-testid="window-${acts[0]}"]`);
  check(await w0.getByText("Entered by site").isVisible(), "timeline shows Entered by site");
  check(await w0.getByText(/Paper diary\), entered by/).isVisible(), "timeline shows source and who typed it");
  check(await w0.getByText(/Protocol deviation: dismissed/).isVisible(), "timeline shows the withdrawn suggestion");
  check(await panel.locator(`[data-testid="window-${acts[1]}"]`).getByText(/Protocol deviation: confirmed/).isVisible(), "timeline shows the confirmed deviation");
  await shot(page, "3-timeline");

  const { data: devs } = await svc.from("protocol_deviations").select("status").eq("participant_id", participantId);
  check(JSON.stringify((devs ?? []).map((d) => d.status).sort()) === JSON.stringify(["Dismissed", "Open"]), "database: one open, one dismissed");
  check(errors.length === 0, `no page errors${errors.length ? `: ${errors.join(" | ")}` : ""}`);
} catch (e) {
  console.error("E2E aborted:", e);
  failures.push(String(e?.message ?? e));
} finally {
  if (browser) await browser.close();
  if (participantId) {
    await svc.from("protocol_deviations").delete().eq("participant_id", participantId);
    for (const t of ["p360_followups", "p360_audit_trail", "participant_responses", "participant_activities"]) await svc.from(t).delete().eq("participant_id", participantId);
    await svc.from("participants").delete().eq("id", participantId);
  }
  if (scheduleId) await svc.from("study_instrument_config").delete().eq("id", scheduleId);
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
