// Part 69 (docs/part69-plan.md): the CRC workflow in a real browser (DEV Supabase only).
// 69a: a coordinator logs, edits, closes and voids a protocol deviation on its own page; Safety Reporting no longer
// shows deviations; an Auditor can view but not change.
// 69b/69c: Quick setup of a schedule-only visit plan, PI approval, next visits on the participant list and page, recording
// a visit done outside its window and starting a deviation from it, and the Visits & follow-ups page.
// 69e: Summary under Dashboard, This/Next week, the per-user once-a-day pop-up.
// 69d: a coordinator assigns a task to the PI (picked from the study team); the PI sees it in My tasks and completes it;
// a task is cancelled with a reason, never deleted.
// Usage: node tests/e2e/site360-crc.mjs   (starts its own `next dev` on port 3100 with .env.dev)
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
const shot = (p, n) => p.screenshot({ path: `test-screenshots/e2e-p69-${n}.png`, fullPage: true });
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
const coord = { email: `e2e-p69-c-${run}@example.test`, password: `Pw-${randomUUID()}` };
const pi = { email: `e2e-p69-pi-${run}@example.test`, password: `Pw-${randomUUID()}` };
const aud = { email: `e2e-p69-a-${run}@example.test`, password: `Pw-${randomUUID()}` };
const PCODE = `P-${run}`;
let orgId, siteId, studyId, participantId, server, browser;
const userIds = [];
const isoDay = (offset = 0) => { const d = new Date(); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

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
async function openPanel(page, panel, heading) {
  await page.goto(`${BASE}/site360/studies/${studyId}/${panel}`, { waitUntil: "networkidle", timeout: 120000 });
  // Older panels (Safety Reporting) title with a div, newer ones with a heading.
  await (panel === "safety" || panel === "participants" ? page.getByText(heading, { exact: panel === "safety" }).last() : page.getByRole("heading", { name: heading }).first()).waitFor({ timeout: 90000 });
}

try {
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-p69-${run}`, type: "Site" }]).select("id").single(), "org").data.id;
  await makeUser(coord, "Site Coordinator", "Casey Coord");
  await makeUser(aud, "Auditor", "Alex Auditor");
  await makeUser(pi, "Investigator", "Dr Pat Lee");
  studyId = must(await svc.from("studies").insert([{ org_id: orgId, user_id: coord.id, study_id: `P69-${run}`, status: "Active", protocol: "P69 E2E", phase: "Phase II", sponsor: "E2E" }]).select("id").single(), "study").data.id;
  must(await svc.from("study_members").insert([{ org_id: orgId, study_id: studyId, user_id: pi.id, email: pi.email, full_name: "Dr Pat Lee", role: "PI", is_active: true },
    { org_id: orgId, study_id: studyId, user_id: coord.id, email: coord.email, full_name: "Casey Coord", role: "Site Coordinator", is_active: true }]), "team");
  siteId = must(await svc.from("sites").insert([{ org_id: orgId, site_name: `E2E Site ${run}`, site_code: "101", pi_name: "Dr Pat Lee", status: "Active" }]).select("id").single(), "site").data.id;
  must(await svc.from("site_studies").insert([{ site_id: siteId, study_id: studyId, org_id: orgId, status: "Active" }]), "site study");
  participantId = must(await svc.from("participants").insert([{ org_id: orgId, study_id: studyId, site_id: siteId, participant_code: PCODE,
    full_name: "Pat Participant", email: `e2e-p69-p-${run}@example.test`, status: "enrolled" }]).select("id").single(), "participant").data.id;
  must(await svc.from("ae_reports").insert([{ org_id: orgId, site_id: siteId, study_id: studyId, participant_id: participantId, ae_number: "AE-001",
    description: "Grade 2 nausea", severity: "Moderate", relatedness: "Possible", is_serious: false, status: "Open" }]), "ae");

  await startServer();
  browser = await chromium.launch({ channel: "chrome" });
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });

  // ── 69a Protocol deviations ─────────────────────────────────────────────────────────────────────────────────────
  await signIn(page, coord);
  await openPanel(page, "safety", "Safety Reporting");
  check(await page.getByText("Deviations", { exact: true }).count() === 0, "Safety Reporting has no Deviations tile");
  check(await page.getByRole("button", { name: "Protocol deviations" }).count() >= 1, "sidebar has a Protocol deviations item");

  await openPanel(page, "deviations", "Protocol deviations");
  check(await page.getByText("No open deviations.").isVisible(), "empty state");
  await page.getByRole("button", { name: "Log deviation" }).click();
  let dlg = page.getByRole("dialog", { name: "Log a protocol deviation" });
  await dlg.waitFor();
  check(await dlg.getByRole("button", { name: "Log deviation" }).isDisabled(), "Log disabled until the form is valid");
  await dlg.locator("#dv-p").selectOption({ label: PCODE });
  await dlg.locator("#dv-s").selectOption("Minor");
  await dlg.locator("#dv-c").selectOption("Out-of-window visit");
  await dlg.locator("#dv-desc").fill("Cycle 2 Day 1 done 2 days after the window closed.");
  await dlg.locator("#dv-ae").selectOption({ index: 1 });
  check(await dlg.getByText("What happens next:").isVisible(), "log dialog shows What happens next");
  await dlg.getByRole("button", { name: "Log deviation" }).click();
  await dlg.waitFor({ state: "detached", timeout: 30000 });
  const row = page.locator("tr", { hasText: "DEV-001" });
  await row.waitFor({ timeout: 30000 });
  check((await row.innerText()).includes(PCODE) && (await row.innerText()).includes("AE-001"), "the new deviation lists participant and related AE");
  await shot(page, "1-deviations");

  await row.getByRole("button", { name: "Open DEV-001" }).click();
  dlg = page.getByRole("dialog", { name: /DEV-001/ });
  await dlg.getByRole("button", { name: "Edit" }).click();
  dlg = page.getByRole("dialog", { name: "Edit DEV-001" });
  await dlg.locator("#dv-s").selectOption("Major");
  check(await dlg.getByRole("button", { name: "Save changes" }).isDisabled(), "edit needs a reason");
  await dlg.locator("#dv-r").fill("PI reassessed severity");
  await dlg.getByRole("button", { name: "Save changes" }).click();
  await dlg.waitFor({ state: "detached", timeout: 30000 });
  await page.getByText("DEV-001 updated.").waitFor({ timeout: 30000 });
  check((await page.locator("tr", { hasText: "DEV-001" }).innerText()).includes("Major"), "severity now Major");

  await page.locator("tr", { hasText: "DEV-001" }).getByRole("button", { name: "Open DEV-001" }).click();
  await page.getByRole("dialog", { name: /DEV-001/ }).getByRole("button", { name: "Close deviation" }).click();
  dlg = page.getByRole("dialog", { name: "Close DEV-001" });
  check(await dlg.getByRole("button", { name: "Confirm" }).isDisabled(), "closing needs a note");
  await dlg.locator("#dv-note").fill("Reported to IRB; reminder calls added");
  await dlg.getByRole("button", { name: "Confirm" }).click();
  await dlg.waitFor({ state: "detached", timeout: 30000 });
  check(await page.getByText("No open deviations.").isVisible(), "closed deviation leaves the open list");
  await page.getByRole("tab", { name: "Closed" }).click();
  check(await page.locator("tr", { hasText: "DEV-001" }).count() === 1, "closed list shows DEV-001");

  const dbDev = must(await svc.from("protocol_deviations").select("status, severity, closed_by, close_note").eq("study_id", studyId).single(), "dev").data;
  check(dbDev.status === "Closed" && dbDev.severity === "Major" && dbDev.closed_by === coord.id, "database row closed by the coordinator");
  const audit = must(await svc.from("site360_audit_trail").select("action").eq("study_id", studyId).eq("entity", "protocol_deviation"), "audit").data.map((a) => a.action).sort();
  check(JSON.stringify(audit) === JSON.stringify(["Protocol deviation closed", "Protocol deviation edited", "Protocol deviation logged"]), "audit trail has logged, edited, closed");

  // Auditor: view only.
  await page.context().clearCookies();
  await page.evaluate(() => localStorage.clear());
  await signIn(page, aud);
  await openPanel(page, "deviations", "Protocol deviations");
  check(await page.getByRole("button", { name: "Log deviation" }).count() === 0, "auditor has no Log deviation button");
  await page.getByRole("tab", { name: "Closed" }).click();
  await page.locator("tr", { hasText: "DEV-001" }).getByRole("button", { name: "Open DEV-001" }).click();
  check(await page.getByRole("dialog", { name: /DEV-001/ }).getByRole("button", { name: "Reopen" }).count() === 0, "auditor can't reopen");
  await page.keyboard.press("Escape");
  await page.context().clearCookies();
  await page.evaluate(() => localStorage.clear());

  // ── 69b/69c Visit schedule and next visits ───────────────────────────────────────────────────────────────────────
  await signIn(page, coord);
  await openPanel(page, "sourcedocs", "Source documents");
  await page.getByRole("button", { name: "Start source documents" }).click();
  await page.getByRole("button", { name: "Quick setup" }).click();
  dlg = page.getByRole("dialog", { name: "Quick setup" });
  await dlg.locator("#qs-len").fill("21");
  await dlg.locator("#qs-extra").fill("8");
  check(await dlg.getByText("What happens next:").isVisible(), "Quick setup shows What happens next");
  await dlg.getByRole("button", { name: "Add visits" }).click();
  await dlg.waitFor({ state: "detached" });
  check(await page.getByText("Cycle day 8 ± 3 d").isVisible(), "Quick setup added the Day 8 cycle visit");
  check(await page.locator('input[name="sr-anchor"][value="previous_actual"]').isChecked(), "schedule rules show the anchor choice");
  await page.getByRole("button", { name: "Save draft" }).click();
  await page.getByRole("button", { name: "Saved" }).waitFor({ timeout: 30000 });
  check(await page.getByRole("button", { name: /Preview worksheets/ }).count() === 0, "no worksheet button for a schedule-only draft");
  await page.context().clearCookies();
  await page.evaluate(() => localStorage.clear());

  await signIn(page, pi);
  await openPanel(page, "sourcedocs", "Source documents");
  await page.getByRole("button", { name: "Approve (PI)" }).click();
  dlg = page.getByRole("dialog").last();
  await dlg.locator("#ap-pw").fill(pi.password);
  await dlg.getByRole("button", { name: "Approve", exact: true }).click();
  await page.getByText(/visit dates now show/).waitFor({ timeout: 30000 });
  check(true, "PI approved the schedule-only version");
  await page.context().clearCookies();
  await page.evaluate(() => localStorage.clear());

  await signIn(page, coord);
  await openPanel(page, "participants", /^Participants/);
  check(await page.getByRole("columnheader", { name: "Next visit" }).count() === 1, "participant list has a Next visit column");
  await page.getByText("Book or record Cycle 1 · Day 1").first().waitFor({ timeout: 30000 });
  check(true, "list says what to enter first (no invented date)");
  await page.getByRole("button", { name: `Open ${PCODE}` }).click();
  const card = page.getByLabel("Next visits");
  await card.waitFor({ timeout: 30000 });
  await card.getByRole("button", { name: "Done: Cycle 1 · Day 1" }).click();
  dlg = page.getByRole("dialog", { name: "Record visit done: Cycle 1 · Day 1" });
  await dlg.locator("#vr-date").fill(isoDay(-3));
  check(await dlg.getByText("What happens next:").isVisible(), "record dialog shows What happens next");
  await dlg.getByRole("button", { name: "Record visit done" }).click();
  await dlg.waitFor({ state: "detached", timeout: 30000 });
  await card.getByText("Estimated").first().waitFor({ timeout: 30000 }).catch(() => {});
  const cardText = await card.innerText();
  check(cardText.includes("Estimated") && cardText.includes("Cycle 1 · Day 8") && !cardText.includes("to see the next visits"), "next visit Cycle 1 Day 8 shows as Estimated");
  await shot(page, "2-participant-visits");

  // Day 8 is due in 4 days (window ± 3): done today is outside the window, so a reason is needed and a deviation is offered.
  await card.getByRole("button", { name: "Done: Cycle 1 · Day 8" }).first().click();
  dlg = page.getByRole("dialog", { name: "Record visit done: Cycle 1 · Day 8" });
  await dlg.locator("#vr-date").fill(isoDay(0));
  await dlg.getByText("outside the protocol window").waitFor();
  check(await dlg.getByRole("button", { name: "Record visit done" }).isDisabled(), "out-of-window needs a reason");
  await dlg.locator("#vr-reason").fill("Participant could only come today");
  await dlg.getByRole("button", { name: "Record visit done" }).click();
  await dlg.waitFor({ state: "detached", timeout: 30000 });
  await card.getByRole("button", { name: "Log a deviation" }).click();
  dlg = page.getByRole("dialog", { name: "Log a protocol deviation" });
  await dlg.waitFor({ timeout: 30000 });
  check(await dlg.locator("#dv-c").inputValue() === "Out-of-window visit", "deviation form opens filled in (Out-of-window visit)");
  check((await dlg.locator("#dv-desc").inputValue()).includes("Cycle 1 · Day 8"), "deviation description names the visit");
  await dlg.getByRole("button", { name: "Cancel" }).click();

  await openPanel(page, "visits", "Visits & follow-ups");
  await page.getByLabel("Show the next").selectOption("30");
  const vrow = page.locator("tr", { hasText: "Cycle 2 · Day 1" });
  await vrow.first().waitFor({ timeout: 30000 });
  check((await vrow.first().innerText()).includes(PCODE), "Visits & follow-ups lists the participant's Cycle 2 Day 1");
  check(await page.getByRole("button", { name: "Diaries" }).count() >= 1, "sidebar says Diaries");
  await shot(page, "3-visits-page");
  const recs = must(await svc.from("participant_visits").select("occurrence_key, status, reason").eq("participant_id", participantId).is("voided_at", null), "visits").data;
  check(recs.length === 2 && recs.every((r) => r.status === "done") && recs.some((r) => r.reason === "Participant could only come today"), "two done records in the database, with the reason");
  const vAudit = must(await svc.from("site360_audit_trail").select("action").eq("study_id", studyId).eq("action", "Visit recorded as done"), "visit audit").data;
  check(vAudit.length === 2, "audit trail has both visits");
  await page.context().clearCookies();
  await page.evaluate(() => localStorage.clear());

  // ── 69e Summary and the once-a-day pop-up ─────────────────────────────────────────────────────────────────────────
  await signIn(page, coord);
  await openPanel(page, "summary", "Summary");
  const navNames = await page.locator("[data-s360-nav]").allInnerTexts();
  const di = navNames.findIndex((t) => t.trim().startsWith("Dashboard"));
  check(di >= 0 && navNames[di + 1]?.trim().startsWith("Summary"), "Summary sits directly under Dashboard");
  const dayByDay = page.getByRole("region", { name: "Day by day" });
  await dayByDay.getByText(PCODE).first().waitFor({ timeout: 30000 });
  check((await dayByDay.innerText()).includes("Cycle 1 · Day 8"), "this week shows the visit done today");
  check(!(await page.locator("body").innerText()).includes("Pat Participant"), "summary shows codes, not names");
  await page.getByRole("tab", { name: "Next week" }).click();
  await page.getByRole("tab", { name: "Next week", selected: true }).waitFor();
  check(true, "This week / Next week switch");
  const toggle = page.getByLabel(/Show this summary when I open Site360/);
  check(!(await toggle.isChecked()), "pop-up setting is off by default");
  await toggle.check();
  await page.waitForResponse((r) => r.url().includes("/api/v1/site360/summary") && r.request().method() === "POST", { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(500);
  await openPanel(page, "visits", "Visits & follow-ups");
  const pop = page.getByRole("dialog", { name: "Your week" });
  await pop.waitFor({ timeout: 30000 }).catch(() => {});
  check(await pop.isVisible(), "summary pops up on the next Site360 open");
  await shot(page, "4-summary-popup");
  await page.keyboard.press("Escape");
  await pop.waitFor({ state: "detached", timeout: 10000 }).catch(() => {});
  check(!(await pop.isVisible()), "Escape closes the pop-up");
  await openPanel(page, "visits", "Visits & follow-ups");
  await page.waitForTimeout(3000);
  check(await page.getByRole("dialog", { name: "Your week" }).count() === 0, "shown only once a day");
  await page.context().clearCookies();
  await page.evaluate(() => localStorage.clear());
  await signIn(page, aud);
  await openPanel(page, "visits", "Visits & follow-ups");
  await page.waitForTimeout(3000);
  check(await page.getByRole("dialog", { name: "Your week" }).count() === 0, "another user's setting does not apply (per user)");
  await page.context().clearCookies();
  await page.evaluate(() => localStorage.clear());

  // ── 69d Tasks assigned to the study team ─────────────────────────────────────────────────────────────────────────
  await signIn(page, coord);
  await openPanel(page, "tasks", "Tasks");
  check(await page.getByText("No open tasks assigned to you.").isVisible(), "My tasks starts empty");
  await page.getByRole("button", { name: "+ Add task" }).click();
  dlg = page.getByRole("dialog", { name: "Add task" });
  await dlg.locator("#tk-title").fill("Order lab kits for Cycle 2");
  await dlg.locator("#tk-pri").selectOption("High");
  await dlg.locator("#tk-due").fill(isoDay(-1));
  const options = await dlg.locator("#tk-to option").allInnerTexts();
  check(options.some((o) => o.startsWith("Dr Pat Lee")) && options.some((o) => o.startsWith("Casey Coord")) && !options.some((o) => o.includes("Alex Auditor")), "assignee picker lists the study team only");
  await dlg.locator("#tk-to").selectOption({ label: options.find((o) => o.startsWith("Dr Pat Lee")) });
  await dlg.locator("#tk-p").selectOption({ label: PCODE });
  check((await dlg.innerText()).includes("Dr Pat Lee's My tasks"), "What happens next names the assignee");
  await dlg.getByRole("button", { name: "Add task" }).click();
  await dlg.waitFor({ state: "detached", timeout: 30000 });
  await page.getByRole("tab", { name: /All open/ }).click();
  const trow = page.locator("tr", { hasText: "Order lab kits for Cycle 2" });
  await trow.waitFor({ timeout: 30000 });
  check((await trow.innerText()).includes("Dr Pat Lee") && (await trow.innerText()).includes(PCODE), "task shows the assignee and participant");

  await page.getByRole("button", { name: "+ Add task" }).click();
  dlg = page.getByRole("dialog", { name: "Add task" });
  await dlg.locator("#tk-title").fill("Call pharmacy");
  await dlg.getByRole("button", { name: "Add task" }).click();
  await dlg.waitFor({ state: "detached", timeout: 30000 });
  await page.locator("tr", { hasText: "Call pharmacy" }).getByRole("button", { name: "Cancel Call pharmacy" }).click();
  dlg = page.getByRole("dialog", { name: "Cancel task" });
  check(await dlg.getByRole("button", { name: "Cancel task" }).isDisabled(), "cancelling needs a reason");
  await dlg.locator("#tk-cancel").fill("Pharmacy called us first");
  await dlg.getByRole("button", { name: "Cancel task" }).click();
  await dlg.waitFor({ state: "detached", timeout: 30000 });
  await page.getByRole("tab", { name: /Cancelled/ }).click();
  check((await page.locator("tr", { hasText: "Call pharmacy" }).innerText()).includes("Pharmacy called us first"), "cancelled task kept with its reason");
  await shot(page, "5-tasks");
  await page.context().clearCookies();
  await page.evaluate(() => localStorage.clear());

  await signIn(page, pi);
  await openPanel(page, "tasks", "Tasks");
  const myRow = page.locator("tr", { hasText: "Order lab kits for Cycle 2" });
  await myRow.waitFor({ timeout: 30000 });
  check((await myRow.innerText()).includes("(you)"), "the PI sees the task in My tasks");
  await myRow.getByRole("checkbox", { name: "Complete Order lab kits for Cycle 2" }).click();
  await page.getByText('"Order lab kits for Cycle 2" completed.').waitFor({ timeout: 30000 });
  const dbTasks = must(await svc.from("site_tasks").select("title, status, assigned_to, completed_at, cancel_reason").eq("study_id", studyId), "tasks").data;
  check(dbTasks.length === 2 && dbTasks.some((t) => t.status === "Completed" && t.assigned_to === pi.id && t.completed_at) && dbTasks.some((t) => t.status === "Cancelled" && t.cancel_reason), "database: one completed by the PI, one cancelled, none deleted");
  const tAudit = must(await svc.from("site360_audit_trail").select("action").eq("study_id", studyId).eq("entity", "site_task"), "task audit").data.map((a) => a.action).sort();
  check(JSON.stringify(tAudit) === JSON.stringify(["Task cancelled", "Task completed", "Task created", "Task created"]), "task audit trail complete");
  await page.context().clearCookies();
  await page.evaluate(() => localStorage.clear());

  // __NEXT_SECTIONS__

  check(errors.length === 0, `no page errors${errors.length ? `: ${errors.join(" | ")}` : ""}`);
} catch (e) {
  console.error("E2E aborted:", e);
  const open = browser?.contexts()[0]?.pages()[0];
  if (open) await shot(open, "abort").catch(() => {});
  failures.push(String(e?.message ?? e));
} finally {
  if (browser) await browser.close();
  // Site360 audit rows are append-only and stay on DEV as test evidence.
  if (studyId) {
    await svc.from("protocol_deviations").delete().eq("study_id", studyId);
    await svc.from("participant_visits").delete().eq("study_id", studyId);
    await svc.from("study_members").delete().eq("study_id", studyId);
    await svc.from("site_tasks").delete().eq("study_id", studyId);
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
