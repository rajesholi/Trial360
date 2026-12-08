// Part 52: reminders in a real browser (DEV Supabase only). An Investigator switches reminders on (approval reference
// required); a reminder is queued and sent; the participant sees it in Messages and switches reminders off; the site
// sees the last reminder, the timeline line and the "Reminders off" flag.
// Usage: node tests/e2e/p360-reminders.mjs   (starts its own `next dev` on port 3100 with .env.dev)
// Requirements (Participant360 URS, docs/participant360/validation/requirements.csv): PTP-33, PTP-36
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
const shot = (p, n) => p.screenshot({ path: `test-screenshots/e2e-p52-${n}.png`, fullPage: true });
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
const waited = (loc, ms = 30000) => loc.waitFor({ timeout: ms }).then(() => true, () => false);
const inv = { email: `e2e-p52-pi-${run}@example.test`, password: `Pw-${randomUUID()}` };
const pat = { email: `e2e-p52-p-${run}@example.test`, password: `Pw-${randomUUID()}` };
const hours = (h) => new Date(Date.now() + h * 3600000).toISOString();
const code = `M-${run}`;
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

async function newPage(width = 1400) {
  const ctx = await browser.newContext({ viewport: { width, height: 950 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });
  return { page, errors };
}

/** Sends this participant's due reminders the way the cron route does, without a real email (no Resend key on DEV). */
async function sendDue() {
  must(await svc.rpc("p360_queue_reminders"), "queue");
  const { data } = must(await svc.rpc("p360_claim_reminders", { p_limit: 500 }), "claim");
  for (const n of data ?? []) {
    const { data: q } = await svc.from("participant_notifications").select("participant_id").eq("id", n.id).single();
    if (q?.participant_id === participantId) must(await svc.rpc("p360_mark_reminder", { p_id: n.id, p_sent: true, p_error: null }), "mark");
    else await svc.from("participant_notifications").update({ status: "pending" }).eq("id", n.id);
  }
}

try {
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-p52-${run}`, type: "Site" }]).select("id").single(), "org").data.id;
  inv.id = must(await svc.auth.admin.createUser({ email: inv.email, password: inv.password, email_confirm: true }), "user").data.user.id;
  userIds.push(inv.id);
  must(await svc.from("user_roles").insert([{ user_id: inv.id, org_id: orgId, role: "Investigator", email: inv.email, full_name: "Dr Pat Lee", is_active: true }]), "role");
  studyId = must(await svc.from("studies").insert([{ org_id: orgId, user_id: inv.id, study_id: `P52-${run}`, status: "Active", protocol: "P52 E2E", phase: "Phase II", sponsor: "E2E" }]).select("id").single(), "study").data.id;
  siteId = must(await svc.from("sites").insert([{ org_id: orgId, site_name: `E2E Site ${run}`, site_code: "101", pi_name: "Dr Pat Lee", status: "Active" }]).select("id").single(), "site").data.id;
  must(await svc.from("site_studies").insert([{ site_id: siteId, study_id: studyId, org_id: orgId, status: "Active" }]), "site study");
  must(await svc.from("study_members").insert([{ org_id: orgId, study_id: studyId, user_id: inv.id, email: inv.email, role: "Investigator", is_active: true }]), "member");
  participantId = must(await svc.from("participants").insert([{ org_id: orgId, study_id: studyId, site_id: siteId, participant_code: code,
    full_name: "Mo Remind", email: pat.email, status: "enrolled", enrolled_at: hours(-48) }]).select("id").single(), "participant").data.id;
  const pu = must(await svc.auth.admin.createUser({ email: pat.email, password: pat.password, email_confirm: true }), "participant login").data.user.id;
  userIds.push(pu);
  must(await svc.from("p360_accounts").insert([{ org_id: orgId, participant_id: participantId, auth_user_id: pu, status: "active", activated_at: hours(-47) }]), "account");
  must(await svc.from("participant_preferences").insert([{ participant_id: participantId, timezone: "UTC" }]), "prefs");
  instrumentId = must(await svc.from("instruments").insert([{ org_id: orgId, name: `Evening diary ${run}` }]).select("id").single(), "instrument").data.id;
  versionId = must(await svc.from("instrument_versions").insert([{ instrument_id: instrumentId, version_label: "1" }]).select("id").single(), "version").data.id;

  await startServer();
  browser = await chromium.launch({ channel: "chrome" });

  // 1. Investigator: reminders are off; switching on needs the approval reference.
  const i = await newPage();
  await i.page.goto(`${BASE}/site360/login`, { waitUntil: "networkidle", timeout: 180000 });
  await i.page.fill('input[type="email"]', inv.email);
  await i.page.fill('input[type="password"]', inv.password);
  await i.page.getByRole("button", { name: /sign in/i }).first().click();
  await i.page.waitForURL(/\/site360(\/)?$/, { timeout: 60000 }).catch(() => {});
  await i.page.goto(`${BASE}/site360/participant360/follow-up`, { waitUntil: "networkidle", timeout: 120000 });
  const card = i.page.getByTestId("reminder-settings");
  await card.waitFor({ timeout: 60000 });
  check(await card.getByText("Email reminders: Off").isVisible(), "reminders start off");
  await card.getByRole("button", { name: "Change settings" }).click();
  const dlg = i.page.getByRole("dialog", { name: "Reminder settings" });
  await dlg.getByLabel("Email reminders").selectOption("on");
  const save = dlg.getByRole("button", { name: "Save settings" });
  check(await save.isDisabled(), "switching on needs the approval reference");
  await dlg.getByLabel("Approval reference").fill("IRB-2026-114 amendment 2");
  await dlg.getByLabel("Approval date").fill(new Date().toISOString().slice(0, 10));
  await dlg.getByLabel("Quiet hours start").fill("00:00");
  await dlg.getByLabel("Quiet hours end").fill("00:00");
  check(await dlg.getByText(/What happens next: reminders start with the next window that opens/).isVisible(), "dialog explains what happens next");
  await shot(i.page, "1-settings");
  await save.click();
  check(await waited(i.page.getByText("Reminder settings saved. Reminders are on for this study.")), "settings saved");
  check(await card.getByText("Email reminders: On").isVisible(), "reminders show as on");

  // 2. A window opens; the reminder is queued and sent.
  // Fix 26: the window opens at the moment reminders were switched on, in database time. A start time from this
  // computer's clock can be a second ahead of the database, and the queue skips a window that has not opened yet.
  const { data: rs } = must(await svc.from("p360_study_settings").select("reminders_on_at").eq("study_id", studyId).single(), "settings");
  activityId = must(await svc.from("participant_activities").insert([{ participant_id: participantId, study_id: studyId, instrument_version_id: versionId,
    activity_type: "diary", status: "scheduled", window_start: rs.reminders_on_at, window_end: hours(6) }]).select("id").single(), "window").data.id;
  await sendDue();
  const { data: n } = await svc.from("participant_notifications").select("kind, status").eq("activity_id", activityId);
  check(n?.length === 1 && n[0].kind === "ready" && n[0].status === "sent", `reminder queued and sent: ${JSON.stringify(n)}`);

  // 3. Participant: Messages shows it; Settings switches reminders off.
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
  await p.page.getByRole("button", { name: "Messages", exact: true }).click();
  check(await waited(p.page.getByText("A new entry was ready to complete.")), "participant sees the reminder in Messages");
  await shot(p.page, "2-messages");
  await p.page.getByRole("button", { name: "Settings", exact: true }).click();
  const sw = p.page.getByRole("switch", { name: "Email reminders" });
  await sw.waitFor({ timeout: 30000 });
  check(await sw.getAttribute("aria-checked") === "true", "reminders show as on for the participant");
  await sw.click();
  check(await waited(p.page.getByText("Off. You will not get reminder emails.")), "participant switched reminders off");
  await shot(p.page, "3-settings-off");
  const { data: pref } = await svc.from("participant_preferences").select("reminders_off").eq("participant_id", participantId).single();
  check(pref?.reminders_off === true, "the choice is saved");

  // 4. Site: last reminder, flag, timeline line.
  await i.page.reload({ waitUntil: "networkidle" });
  const row = i.page.locator(`[data-testid="participant-${code}"]`);
  await row.waitFor({ timeout: 60000 });
  check(await row.getByText("Reminders off").isVisible(), "site sees the participant switched reminders off");
  check((await row.locator("td").nth(4).innerText()).trim() !== "-", "site sees the last reminder time");
  await row.click();
  const panel = i.page.getByRole("dialog", { name: "Participant timeline" });
  check(await waited(panel.getByText(/Ready reminder: sent/)), "timeline shows the reminder");
  await shot(i.page, "4-timeline");

  const audit = must(await svc.from("p360_audit_trail").select("action").eq("org_id", orgId), "audit").data.map((a) => a.action);
  check(audit.includes("Reminders switched on") && audit.includes("Reminders switched off by participant"), `audit trail: ${audit.join(", ")}`);
  const errs = [...i.errors, ...p.errors];
  check(errs.length === 0, `no page errors${errs.length ? `: ${errs.join(" | ")}` : ""}`);
} catch (e) {
  console.error("E2E aborted:", e);
  failures.push(String(e?.message ?? e));
} finally {
  if (browser) await browser.close();
  if (participantId) {
    for (const t of ["participant_notifications", "participant_preferences", "p360_audit_trail", "p360_accounts", "participant_responses", "participant_activities"]) await svc.from(t).delete().eq("participant_id", participantId);
    await svc.from("participants").delete().eq("id", participantId);
  }
  if (studyId) { await svc.from("p360_study_settings").delete().eq("study_id", studyId); await svc.from("study_members").delete().eq("study_id", studyId); }
  if (versionId) await svc.from("instrument_versions").delete().eq("id", versionId);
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
