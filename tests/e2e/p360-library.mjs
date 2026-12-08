// Part 46 (docs/part46-plan.md): the questionnaire library in a real browser, DEV Supabase only.
// A Site Coordinator builds a 3-question diary with an "only ask if" rule, saves and previews it (the skip works);
// the coordinator can't publish; an Investigator publishes it; a participant answers it in the diary with the skip;
// the published version can't be changed.
// Usage: node tests/e2e/p360-library.mjs   (starts its own `next dev` on port 3100 with .env.dev and email off)
// Requirements (Participant360 URS, docs/participant360/validation/requirements.csv): PTP-06, PTP-07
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
const shot = (p, n) => p.screenshot({ path: `test-screenshots/e2e-p46-${n}.png`, fullPage: true });
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
const pw = () => `Pw-${randomUUID()}`;
const coord = { email: `e2e-p46-c-${run}@example.test`, password: pw() };
const inv = { email: `e2e-p46-i-${run}@example.test`, password: pw() };
const patient = { email: `e2e-p46-p-${run}@example.test`, password: `Diary${run}2026` };
let orgId, siteId, studyId, participantId, server, browser;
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
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-p46-${run}`, type: "Site" }]).select("id").single(), "org").data.id;
  for (const [who, role, name] of [[coord, "Site Coordinator", "Casey Coord"], [inv, "Investigator", "Dr Ivy Inv"]]) {
    who.id = must(await svc.auth.admin.createUser({ email: who.email, password: who.password, email_confirm: true }), "user").data.user.id;
    userIds.push(who.id);
    must(await svc.from("user_roles").insert([{ user_id: who.id, org_id: orgId, role, email: who.email, full_name: name, is_active: true }]), "role");
  }
  studyId = must(await svc.from("studies").insert([{ org_id: orgId, user_id: coord.id, study_id: `E46-${run}`, status: "Active", protocol: "P46 E2E", phase: "Phase II", sponsor: "E2E" }]).select("id").single(), "study").data.id;
  siteId = must(await svc.from("sites").insert([{ org_id: orgId, site_name: `E2E Site ${run}`, site_code: "101", pi_name: "Dr Ivy Inv", status: "Active" }]).select("id").single(), "site").data.id;
  must(await svc.from("site_studies").insert([{ site_id: siteId, study_id: studyId, org_id: orgId, status: "Active" }]), "site study");
  participantId = must(await svc.from("participants").insert([{ org_id: orgId, study_id: studyId, site_id: siteId, participant_code: `P-${run}`,
    full_name: "Dana Tester", email: patient.email, status: "Enrolled", enrolled_at: new Date(Date.now() - 86400000).toISOString() }]).select("id").single(), "participant").data.id;
  patient.id = must(await svc.auth.admin.createUser({ email: patient.email, password: patient.password, email_confirm: true }), "patient").data.user.id;
  userIds.push(patient.id);
  must(await svc.from("p360_accounts").insert([{ org_id: orgId, participant_id: participantId, auth_user_id: patient.id, status: "active", activated_at: new Date().toISOString() }]), "account");

  await startServer();
  browser = await chromium.launch({ channel: "chrome" });

  // 1. Coordinator opens the library from the Site360 sidebar.
  const c = await newPage();
  await site360Login(c.page, coord);
  await c.page.getByRole("button", { name: "Questionnaires" }).first().click();
  await c.page.waitForURL(/\/site360\/participant360\/questionnaires/, { timeout: 60000 });
  await c.page.getByText("No questionnaires yet").waitFor({ timeout: 120000 });
  check(true, "Site360 sidebar opens the empty questionnaire library");
  await shot(c.page, "1-empty");

  // 2. Create a blank questionnaire.
  await c.page.getByRole("button", { name: "New questionnaire" }).click();
  const dlg = c.page.getByRole("dialog", { name: "New questionnaire" });
  check(await dlg.getByText(/What happens next: a draft \(version 1\) is created/).isVisible(), "create dialog explains what happens next");
  await dlg.getByLabel("Name").fill(`E2E diary ${run}`);
  await dlg.getByLabel("Copyright owner").fill("Own / public domain");
  await dlg.getByRole("button", { name: "Create draft" }).click();
  await c.page.getByRole("heading", { name: `E2E diary ${run}` }).waitFor({ timeout: 60000 });

  // 3. Three questions: yes/no; hours (only if yes, 0 to 24); optional notes.
  await c.page.getByRole("button", { name: "Yes / No", exact: true }).click();
  await c.page.getByRole("button", { name: "Whole number", exact: true }).click();
  await c.page.getByRole("button", { name: "Long text", exact: true }).click();
  const texts = c.page.getByLabel("Question text in English");
  await texts.nth(0).fill("Did you feel unwell today?");
  await texts.nth(1).fill("How many hours did you feel unwell?");
  await texts.nth(2).fill("Anything else?");
  const q2 = c.page.getByTestId("item-q2");
  await q2.getByLabel("Lowest value").fill("0");
  await q2.getByLabel("Highest value").fill("24");
  await q2.getByRole("button", { name: /only ask if/ }).click();
  await q2.getByLabel("Condition question").selectOption("q1");
  await q2.getByLabel("Condition answer").selectOption("true");
  await c.page.getByTestId("item-q3").getByLabel("Answer required").uncheck();
  check(await c.page.getByText("Unsaved changes").isVisible(), "the editor marks unsaved changes");
  await c.page.getByRole("button", { name: "Save draft" }).click();
  await c.page.getByText("Draft version 1 saved.").waitFor({ timeout: 60000 });
  check(true, "the draft saves");
  await shot(c.page, "2-editor");
  check(await c.page.getByText("An Investigator or PI publishes this version.").isVisible(), "a Site Coordinator has no Publish button");

  // 4. Preview: answering No skips the hours question.
  await c.page.getByRole("button", { name: "Preview" }).first().click();
  const pv = c.page.getByRole("dialog", { name: "Preview on a phone" });
  await pv.getByText("Did you feel unwell today?").waitFor({ timeout: 30000 });
  check(await pv.getByText("Preview: answers are not saved.").isVisible(), "preview says answers are not saved");
  await pv.getByRole("radio", { name: "No" }).click();
  check(await pv.getByRole("radio", { name: "No" }).getAttribute("aria-checked") === "true" && await pv.getByText("Question 1 of 2").isVisible(),
    "choosing an answer does not move on by itself");
  await pv.getByRole("button", { name: "Next", exact: true }).click();
  await pv.getByText("Anything else?").waitFor({ timeout: 10000 });
  check(await pv.getByText("Question 2 of 2").isVisible(), "preview skips the hours question when the answer is No");
  await pv.getByRole("button", { name: "Next", exact: true }).click();
  await pv.getByText("Review your answers").first().waitFor();
  await shot(c.page, "3-preview-review");
  await pv.getByRole("button", { name: "Close preview" }).click();

  // 5. Investigator publishes with a reason.
  const i = await newPage();
  await site360Login(i.page, inv);
  await i.page.goto(`${BASE}/site360/participant360/questionnaires`, { waitUntil: "networkidle", timeout: 120000 });
  await i.page.getByText(`E2E diary ${run}`).click();
  await i.page.getByRole("button", { name: "Publish version 1" }).click();
  const pub = i.page.getByRole("dialog", { name: "Publish version 1" });
  check(await pub.getByText(/What happens next: version 1 of .* is frozen/).isVisible(), "publish dialog explains the freeze");
  const publishBtn = pub.getByRole("button", { name: "Publish", exact: true });
  check(await publishBtn.isDisabled(), "Publish is disabled until a reason is given");
  await pub.getByLabel("Reason").fill("Reviewed against protocol v2");
  await publishBtn.click();
  await i.page.getByText("Version 1 published.").waitFor({ timeout: 60000 });
  check(await i.page.getByText("No draft open").isVisible(), "after publishing, the questions can't be edited");
  await shot(i.page, "4-published");

  const { data: ver } = await svc.from("instrument_versions").select("id, status, questionnaire, instruments!inner(org_id)").eq("instruments.org_id", orgId).single();
  check(ver.status === "published" && ver.questionnaire.status === "active", "the version is published and marked active");
  const frozen = await svc.from("instrument_versions").update({ change_note: "sneaky" }).eq("id", ver.id);
  check(frozen.error?.message === "version_frozen", "the database refuses a change to the published version");

  // 6. Participant answers it, with the skip rule.
  const activityId = must(await svc.from("participant_activities").insert([{ participant_id: participantId, study_id: studyId, instrument_version_id: ver.id,
    activity_type: "diary", status: "due", window_start: new Date(Date.now() - 3600000).toISOString(), window_end: new Date(Date.now() + 86400000).toISOString() }]).select("id").single(), "activity").data.id;
  const p = await newPage(420);
  await p.page.goto(`${BASE}/participant360/login`, { waitUntil: "networkidle", timeout: 120000 });
  await p.page.getByLabel("Email address").fill(patient.email);
  await p.page.getByLabel("Password", { exact: true }).fill(patient.password);
  await p.page.getByRole("button", { name: "Sign in", exact: true }).click();
  await p.page.waitForURL(`${BASE}/participant360`, { timeout: 60000 });
  await p.page.goto(`${BASE}/participant360/diary?activity=${activityId}`, { waitUntil: "networkidle", timeout: 120000 });
  await p.page.getByText("Did you feel unwell today?").waitFor({ timeout: 60000 });
  check(await p.page.getByText("Question 1 of 2").isVisible(), "the participant starts at question 1 of 2");
  await p.page.getByRole("radio", { name: "Yes" }).click();
  await p.page.getByRole("button", { name: "Next", exact: true }).click();
  await p.page.getByText("How many hours did you feel unwell?").waitFor();
  check(await p.page.getByText("Question 2 of 3").isVisible(), "answering Yes shows the hours question");
  await p.page.getByLabel("How many hours did you feel unwell?").fill("30");
  check(await p.page.getByText("Enter a number from 0 to 24.").isVisible(), "an out-of-range number is explained on screen");
  await p.page.getByLabel("How many hours did you feel unwell?").fill("3");
  await p.page.getByRole("button", { name: "Next", exact: true }).click();
  await p.page.getByText("Anything else?").waitFor();
  await p.page.getByRole("button", { name: "Next", exact: true }).click();
  await p.page.getByText("Review your answers").first().waitFor();
  await shot(p.page, "5-participant-review");
  await p.page.getByRole("button", { name: "Send my answers" }).click();
  await p.page.getByText("Thank you. Your answers were sent.").waitFor({ timeout: 60000 });
  const resp = must(await svc.from("participant_responses").select("payload, window_evaluation_result").eq("activity_id", activityId).single(), "response").data;
  check(JSON.stringify(resp.payload) === JSON.stringify({ q1: true, q2: 3 }) && resp.window_evaluation_result === "in_window", `the server saved the answers by question id (${JSON.stringify(resp.payload)})`);
  await shot(p.page, "6-participant-done");

  // 7. Audit and page errors.
  const audit = must(await svc.from("p360_audit_trail").select("action").eq("org_id", orgId).is("participant_id", null).order("sequence_no"), "audit").data.map((a) => a.action);
  check(JSON.stringify(audit) === JSON.stringify(["Questionnaire created", "Questionnaire draft saved", "Questionnaire published"]), `library audit trail: ${audit.join(", ")}`);
  const allErrors = [...c.errors, ...i.errors, ...p.errors];
  check(allErrors.length === 0, `no page errors${allErrors.length ? `: ${allErrors.join(" | ")}` : ""}`);
} catch (e) {
  console.error("E2E aborted:", e);
  failures.push(String(e?.message ?? e));
} finally {
  if (browser) await browser.close();
  if (participantId) {
    await svc.from("p360_accounts").delete().eq("participant_id", participantId);
    await svc.from("participant_responses").delete().eq("participant_id", participantId);
    await svc.from("participant_activities").delete().eq("participant_id", participantId);
    await svc.from("participants").delete().eq("id", participantId);
  }
  if (orgId) {
    const { data: ins } = await svc.from("instruments").select("id").eq("org_id", orgId);
    const ids = (ins ?? []).map((x) => x.id);
    if (ids.length) {
      const { data: vs } = await svc.from("instrument_versions").select("id").in("instrument_id", ids);
      const vids = (vs ?? []).map((v) => v.id);
      if (vids.length) { await svc.from("instrument_items").delete().in("instrument_version_id", vids); await svc.from("instrument_versions").delete().in("id", vids); }
      await svc.from("instruments").delete().in("id", ids);
    }
    await svc.from("p360_audit_trail").delete().eq("org_id", orgId);
  }
  if (siteId) { await svc.from("site_studies").delete().eq("site_id", siteId); await svc.from("sites").delete().eq("id", siteId); }
  if (studyId) await svc.from("studies").delete().eq("id", studyId);
  if (orgId) await svc.from("user_roles").delete().eq("org_id", orgId);
  for (const id of userIds) await svc.auth.admin.deleteUser(id);
  if (orgId) await svc.from("organizations").delete().eq("id", orgId);
  if (server) { if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(server.pid), "/T", "/F"], { shell: true }); else server.kill(); }
  console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL PASSED");
  process.exit(failures.length ? 1 : 0);
}
