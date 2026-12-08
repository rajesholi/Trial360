// Part 65c + 65d (docs/part65-plan.md) in a real browser (DEV Supabase only): a coordinator prints the screening log,
// downloads the enrolment log as CSV (both audited), and corrects a participant's phone with a reason that shows in
// History. Usage: start a DEV-pointed server, then: E2E_BASE=http://localhost:3101 node tests/e2e/site360-logs-edit.mjs
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";
process.loadEnvFile(".env.dev");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!url.includes("ikjusswwskrkjwxovgza")) throw new Error("not dev");
const svc = createClient(url, process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const BASE = process.env.E2E_BASE ?? "http://localhost:3100";
const run = randomUUID().slice(0, 8);
const coord = { email: `e2e-l65-${run}@example.test`, password: `Pw-${randomUUID()}` };
mkdirSync("test-screenshots", { recursive: true });
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
const iso = (d) => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10);
let browser;

try {
  const orgId = must(await svc.from("organizations").insert([{ name: `e2e-l65-${run}`, type: "Site" }]).select("id").single(), "org").data.id;
  const userId = must(await svc.auth.admin.createUser({ email: coord.email, password: coord.password, email_confirm: true }), "user").data.user.id;
  must(await svc.from("user_roles").insert([{ user_id: userId, org_id: orgId, role: "Site Coordinator", email: coord.email, full_name: "Casey Coord", is_active: true }]), "role");
  const studyId = must(await svc.from("studies").insert([{ org_id: orgId, user_id: userId, study_id: `L65-${run}`, status: "Active", protocol: "Logs E2E", phase: "Phase II", sponsor: "E2E" }]).select("id").single(), "study").data.id;
  const siteId = must(await svc.from("sites").insert([{ org_id: orgId, site_name: `E2E Logs ${run}`, site_code: "101", pi_name: "Dr Pat Lee", status: "Active" }]).select("id").single(), "site").data.id;
  must(await svc.from("site_studies").insert([{ site_id: siteId, study_id: studyId, org_id: orgId, status: "Active" }]), "site study");

  const user = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  const session = must(await user.auth.signInWithPassword(coord), "sign in").data.session;
  const api = async (path, body) => {
    const res = await fetch(`${BASE}/api/v1${path}`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify(body) });
    const json = await res.json();
    if (!res.ok) throw new Error(`${path}: ${res.status} ${JSON.stringify(json)}`);
    return json;
  };
  const indexId = (await api("/isf/index", { site_id: siteId, study_id: studyId })).index_id;
  const item = must(await svc.from("isf_index_items").select("id").eq("index_id", indexId).eq("subartifact_code", "ISF_03.03.01-01").single(), "item").data.id;
  const staging = `${siteId}/staging/${userId}/${run}/icf.txt`;
  must(await user.storage.from("isf-documents").upload(staging, new Blob(["ICF"], { type: "text/plain" }), { contentType: "text/plain" }), "upload");
  const receipt = await api("/isf/uploads", { site_id: siteId, study_id: studyId, staging_path: staging, file_name: "icf.txt" });
  const icf = (await api("/isf/records", { item_id: item, receipt_id: receipt.receipt_id, title: "Main ICF" })).record_id;
  must(await svc.from("isf_documents").update({ status: "Approved", version: "1.0" }).eq("id", icf), "approve");
  const add = (code, name) => api("/site360/participants", { site_id: siteId, study_id: studyId, participant_code: code, full_name: name, email: `${code.toLowerCase()}-${run}@example.test`,
    phone: "555-0100", consent: { form_id: icf, signed_on: iso(-3), consent_by: "Casey Coord" } });
  const enrolled = (await add(`E-${run}`, "Erin Enrolled")).id;
  await api("/site360/participants/status", { participant_id: enrolled, status: "enrolled", reason: "Eligible" });
  const failed = (await add(`F-${run}`, "Finn Failed")).id;
  await api("/site360/participants/status", { participant_id: failed, status: "screen_failed", reason: "Lab value out of range" });

  browser = await chromium.launch({ channel: "chrome" });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 950 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });
  await page.goto(`${BASE}/site360/login`, { waitUntil: "networkidle", timeout: 120000 });
  await page.fill('input[type="email"]', coord.email);
  await page.fill('input[type="password"]', coord.password);
  await page.getByRole("button", { name: /sign in/i }).first().click();
  await page.waitForURL((u) => /\/site360/.test(u.pathname) && !u.pathname.includes("login"), { timeout: 60000 });
  await page.goto(`${BASE}/site360/studies/${studyId}/participants`, { waitUntil: "networkidle", timeout: 120000 });

  // 65c: print the screening log.
  await page.getByText("Participant logs").waitFor({ timeout: 30000 });
  const [popup] = await Promise.all([page.waitForEvent("popup"), page.getByRole("button", { name: "Print Screening log" }).click()]);
  await popup.getByText(`F-${run}`).waitFor({ timeout: 30000 });
  const printed = await popup.locator("body").innerText();
  check(/Screening log/.test(printed) && printed.includes(`E-${run}`) && /Screen failed/.test(printed) && /Lab value out of range/.test(printed), "printed screening log lists both participants with the screen-failure reason");
  check(/Confidential: contains participant names/.test(printed), "printed log is marked confidential");
  await popup.screenshot({ path: "test-screenshots/e2e-p65c-print.png", fullPage: true });
  await popup.close();

  // 65c: download the enrolment log.
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download Enrolment log (identification code list) as CSV" }).click()]);
  const csv = readFileSync(await download.path(), "utf8").replace(/^﻿/, "").trim().split(/\r\n/);
  check(download.suggestedFilename().startsWith("enrolment_log_") && csv.length === 2 && csv[1].includes(`E-${run}`) && !csv.join().includes(`F-${run}`), `enrolment log CSV has only the enrolled participant (${download.suggestedFilename()})`);
  const audit = must(await svc.from("p360_audit_trail").select("action").eq("study_id", studyId).like("action", "%log%").order("created_at"), "audit").data.map((a) => a.action);
  check(JSON.stringify(audit) === JSON.stringify(["Screening log printed", "Enrolment log exported"]), `print and export audited (${audit.join(", ")})`);

  // 65d: correct the phone.
  await page.getByRole("button", { name: `Open E-${run}` }).click();
  await page.getByRole("button", { name: "Edit details" }).click();
  const dlg = page.locator('div[role="dialog"][aria-label="Edit participant details"]');
  const save = dlg.getByRole("button", { name: "Save changes" });
  check(await save.isDisabled(), "Save stays disabled until something changes and a reason is given");
  await dlg.getByLabel("Phone").fill("555-0199");
  check(await dlg.getByText("What happens next: the phone is updated.").isVisible(), "dialog says what will change");
  await dlg.getByLabel("Reason for the change").fill("New number given at visit 2");
  await save.click();
  await dlg.waitFor({ state: "detached", timeout: 30000 });
  await page.getByText("555-0199").first().waitFor({ timeout: 30000 });
  check(true, "header shows the new phone");
  await page.getByRole("tab", { name: "History" }).click();
  await page.getByRole("tabpanel").getByText("Participant details changed").first().waitFor({ timeout: 30000 });
  check(await page.getByRole("tabpanel").getByText(/Phone: 555-0100 to 555-0199/).isVisible(), "History shows old and new phone with the reason");
  await page.screenshot({ path: "test-screenshots/e2e-p65d-history.png", fullPage: true });
  check(errors.length === 0, `no page errors (${errors.join(" | ")})`);
} catch (e) {
  console.error(e);
  failures.push(String(e));
} finally {
  await browser?.close();
  console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL PASSED");
  process.exit(failures.length ? 1 : 0);
}
