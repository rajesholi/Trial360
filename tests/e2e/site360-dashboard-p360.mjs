// Site360 study dashboard: the Participant360 tiles (open safety alerts, missed diary entries, participants at risk)
// and the Participant360 pages as sub-items of Participants in the sidebar. DEV Supabase only.
// Usage: node tests/e2e/site360-dashboard-p360.mjs   (starts its own `next dev` on port 3100 with .env.dev)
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
const shot = (p, n) => p.screenshot({ path: `test-screenshots/e2e-dash-p360-${n}.png`, fullPage: true });
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
const coord = { email: `e2e-dash-c-${run}@example.test`, password: `Pw-${randomUUID()}` };
const days = (d) => new Date(Date.now() + d * 86400000).toISOString();
let orgId, siteId, studyId, participantId, instrumentId, versionId, ruleId, server, browser;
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

try {
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-dash-${run}`, type: "Site" }]).select("id").single(), "org").data.id;
  coord.id = must(await svc.auth.admin.createUser({ email: coord.email, password: coord.password, email_confirm: true }), "user").data.user.id;
  userIds.push(coord.id);
  must(await svc.from("user_roles").insert([{ user_id: coord.id, org_id: orgId, role: "Site Coordinator", email: coord.email, full_name: "Casey Coord", is_active: true }]), "role");
  studyId = must(await svc.from("studies").insert([{ org_id: orgId, user_id: coord.id, study_id: `DSH-${run}`, status: "Active", protocol: "Dash E2E", phase: "Phase II", sponsor: "E2E" }]).select("id").single(), "study").data.id;
  siteId = must(await svc.from("sites").insert([{ org_id: orgId, site_name: `E2E Site ${run}`, site_code: "101", pi_name: "Dr Pat Lee", status: "Active" }]).select("id").single(), "site").data.id;
  must(await svc.from("site_studies").insert([{ site_id: siteId, study_id: studyId, org_id: orgId, status: "Active" }]), "site study");
  participantId = must(await svc.from("participants").insert([{ org_id: orgId, study_id: studyId, site_id: siteId, participant_code: `P-${run}`,
    full_name: "Dana Dash", email: `e2e-dash-p-${run}@example.test`, status: "enrolled", enrolled_at: days(-8) }]).select("id").single(), "participant").data.id;
  instrumentId = must(await svc.from("instruments").insert([{ org_id: orgId, name: `Evening diary ${run}` }]).select("id").single(), "instrument").data.id;
  versionId = must(await svc.from("instrument_versions").insert([{ instrument_id: instrumentId, version_label: "1" }]).select("id").single(), "version").data.id;
  must(await svc.rpc("p360_apply_questionnaire", { p_version: versionId, p_q: { resourceType: "Questionnaire", item: [
    { linkId: "ok", type: "boolean", required: true, text: "Did you take your medicine?" }] } }), "questionnaire");
  must(await svc.from("instrument_versions").update({ status: "published", published_at: new Date().toISOString() }).eq("id", versionId), "publish");
  ruleId = must(await svc.from("p360_alert_rules").insert([{ org_id: orgId, study_id: studyId, instrument_version_id: versionId, link_id: "ok",
    operator: "=", value: 0, level: "urgent", label: "Missed medicine", add_reason: "Dashboard e2e", created_by: coord.id }]).select("id").single(), "rule").data.id;
  // 1 done then 3 missed: 3 entries to follow up, and the participant is At risk (Part 55 rules).
  let responseId;
  for (const [d, status] of [[-6, "completed"], [-5, "missing"], [-4, "missing"], [-3, "missing"]]) {
    const a = must(await svc.from("participant_activities").insert([{ participant_id: participantId, study_id: studyId, instrument_version_id: versionId,
      activity_type: "diary", status, window_start: days(d), window_end: days(d + 0.25), missing_at: status === "missing" ? days(d + 0.3) : null,
      completed_at: status === "completed" ? days(d + 0.1) : null }]).select("id").single(), "window").data.id;
    if (status === "completed") responseId = must(await svc.from("participant_responses").insert([{ participant_id: participantId, activity_id: a, instrument_version_id: versionId,
      payload: { ok: false }, entered_at_device: days(d + 0.1), received_at_server: days(d + 0.1), submitted_offline: false }]).select("id").single(), "response").data.id;
  }
  must(await svc.from("p360_alerts").insert([{ org_id: orgId, study_id: studyId, participant_id: participantId, response_id: responseId, rule_id: ruleId,
    level: "urgent", label: "Missed medicine", due_at: days(1) }]), "alert");

  await startServer();
  browser = await chromium.launch({ channel: "chrome" });
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 950 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${BASE}/site360/login`, { waitUntil: "networkidle", timeout: 180000 });
  await page.fill('input[type="email"]', coord.email);
  await page.fill('input[type="password"]', coord.password);
  await page.getByRole("button", { name: /sign in/i }).first().click();
  await page.waitForURL((u) => /\/site360/.test(u.pathname) && !u.pathname.includes("login"), { timeout: 60000 });
  await page.goto(`${BASE}/site360/studies/${studyId}/dashboard`, { waitUntil: "networkidle", timeout: 120000 });

  const p360 = page.getByRole("region", { name: "Participant360" });
  await p360.waitFor({ timeout: 60000 });
  const alertsTile = p360.getByRole("button", { name: /^Open safety alerts: 1\./ });
  await alertsTile.waitFor({ timeout: 30000 }).catch(() => {});
  check(await alertsTile.isVisible(), "alerts tile shows 1 open alert");
  check(await alertsTile.getByText("1 urgent").isVisible().catch(() => false), "alerts tile says 1 urgent");
  const missedTile = p360.getByRole("button", { name: /^Missed diary entries: 3\./ });
  await missedTile.waitFor({ timeout: 30000 }).catch(() => {});
  check(await missedTile.isVisible(), "missed entries tile shows 3");
  check(await p360.getByRole("button", { name: /^Participants at risk: 1\./ }).isVisible(), "at-risk tile shows 1");

  // Sidebar: the Participant360 pages sit under Participants.
  const group = page.getByRole("group", { name: "Participants pages" });
  for (const n of ["Visits & follow-ups", "Diaries", "Safety alerts", "Questionnaires"]) check(await group.getByRole("button", { name: new RegExp(n) }).isVisible(), `sidebar: ${n} under Participants`);
  await shot(page, "1-dashboard");
  // Top bar on one line, as TMF360's (Part 34): 1440px and 1366px.
  for (const w of [1440, 1366]) {
    await page.setViewportSize({ width: w, height: 900 });
    await page.waitForTimeout(400);
    const hdr = await page.locator("header").evaluate((h) => ({ fits: h.scrollWidth <= h.clientWidth, tall: Math.round(h.getBoundingClientRect().height), free: h.clientWidth - [...h.children].reduce((s, c) => s + c.getBoundingClientRect().width, 0) }));
    check(hdr.fits && hdr.tall <= 56, `top bar fits on one line at ${w}px ${JSON.stringify(hdr)}`);
  }
  await page.setViewportSize({ width: 1400, height: 950 });

  // Sidebar: account card, fold Participants, page search, fold to icons with hover labels.
  check(await page.getByRole("button", { name: /^Account: Casey Coord/ }).isVisible(), "user card shows the user's name");
  const header = page.locator("header");
  check(await header.getByRole("button", { name: "Sign out" }).count() === 0 && !(await header.getByText(coord.email).isVisible()), "top bar has no email or Sign out");
  await page.getByRole("button", { name: /^Account: / }).click();
  check(await page.getByRole("menuitem", { name: "Sign out" }).isVisible(), "account menu has Sign out");
  await page.mouse.click(900, 120);
  check(!(await page.getByRole("menuitem", { name: "Sign out" }).isVisible()), "account menu closes on a click outside");
  await page.getByRole("button", { name: "Fold sub-pages" }).click();
  check(!(await group.isVisible()), "Participants sub-pages fold away");
  await page.getByRole("button", { name: "Unfold sub-pages" }).click();
  check(await group.isVisible(), "Participants sub-pages unfold");
  await page.keyboard.press("Control+k");
  const search = page.getByRole("textbox", { name: "Search pages" });
  check(await search.evaluate((el) => el === document.activeElement), "Ctrl+K focuses the page search");
  await search.fill("ques");
  check(await page.getByRole("button", { name: "Questionnaires" }).isVisible() && !(await page.getByRole("button", { name: "Tasks", exact: true }).isVisible()), "search shows only matching pages");
  await search.fill("");
  await page.getByRole("button", { name: "Fold sidebar" }).click();
  await page.waitForTimeout(400);
  const asideW = await page.locator('aside[aria-label="Site360 navigation"]').evaluate((el) => el.getBoundingClientRect().width);
  check(asideW < 120, `sidebar folds to an icon strip (${Math.round(asideW)}px)`);
  await page.getByRole("button", { name: "Tasks", exact: true }).hover();
  check(await page.getByRole("tooltip").filter({ hasText: "Tasks" }).isVisible(), "folded sidebar shows a label on hover");
  await shot(page, "2-folded");
  await page.reload({ waitUntil: "networkidle" });
  check(await page.getByRole("button", { name: "Unfold sidebar" }).isVisible(), "folded state is remembered after reload");
  await page.getByRole("button", { name: "Unfold sidebar" }).click();

  await missedTile.click();
  await page.waitForURL((u) => u.pathname === "/site360/participant360/follow-up", { timeout: 60000 });
  check(new URL(page.url()).searchParams.get("study") === studyId, "missed entries tile opens Diary follow-up on this study");
  check(errors.length === 0, `no page errors${errors.length ? `: ${errors.join(" | ")}` : ""}`);
} catch (e) {
  failures.push(String(e)); console.error(e);
} finally {
  if (browser) await browser.close();
  if (participantId) {
    await svc.from("p360_alerts").delete().eq("participant_id", participantId);
    for (const t of ["p360_followups", "p360_audit_trail", "participant_responses", "participant_activities"]) await svc.from(t).delete().eq("participant_id", participantId);
    await svc.from("participants").delete().eq("id", participantId);
  }
  if (ruleId) await svc.from("p360_alert_rules").delete().eq("id", ruleId);
  if (versionId) { await svc.from("instrument_items").delete().eq("instrument_version_id", versionId); await svc.from("instrument_versions").delete().eq("id", versionId); }
  if (instrumentId) await svc.from("instruments").delete().eq("id", instrumentId);
  if (siteId) { await svc.from("site_studies").delete().eq("site_id", siteId); await svc.from("sites").delete().eq("id", siteId); }
  if (studyId) { await svc.from("site360_audit_trail").delete().eq("study_id", studyId); await svc.from("studies").delete().eq("id", studyId); }
  if (orgId) { await svc.from("p360_audit_trail").delete().eq("org_id", orgId); await svc.from("user_roles").delete().eq("org_id", orgId); }
  for (const id of userIds) await svc.auth.admin.deleteUser(id);
  if (orgId) await svc.from("organizations").delete().eq("id", orgId);
  if (server) { if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(server.pid), "/T", "/F"], { shell: true }); else server.kill(); }
  console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL PASSED");
  process.exit(failures.length ? 1 : 0);
}
