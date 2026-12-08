// Part 65a: the Site360 participant page in a real browser (DEV Supabase only). A coordinator opens a participant from
// the Participants list, sees the key facts and the four tabs, reports an AE that is linked to the participant, records
// a dispense from the IP tab, and sees the history. The AE form on Safety Reporting needs a participant.
// Usage: node tests/e2e/site360-participant-page.mjs   (starts its own `next dev` on port 3100 with .env.dev)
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
const shot = (p, n) => p.screenshot({ path: `test-screenshots/e2e-p65a-${n}.png`, fullPage: true });
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
const coord = { email: `e2e-p65-c-${run}@example.test`, password: `Pw-${randomUUID()}` };
const days = (d) => new Date(Date.now() + d * 86400000).toISOString();
let orgId, siteId, studyId, participantId, otherId, instrumentId, versionId, itemId, server, browser;
const userIds = [];
const code = `P-${run}`;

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
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-p65-${run}`, type: "Site" }]).select("id").single(), "org").data.id;
  coord.id = must(await svc.auth.admin.createUser({ email: coord.email, password: coord.password, email_confirm: true }), "user").data.user.id;
  userIds.push(coord.id);
  must(await svc.from("user_roles").insert([{ user_id: coord.id, org_id: orgId, role: "Site Coordinator", email: coord.email, full_name: "Casey Coord", is_active: true }]), "role");
  studyId = must(await svc.from("studies").insert([{ org_id: orgId, user_id: coord.id, study_id: `P65-${run}`, status: "Active", protocol: "P65 E2E", phase: "Phase II", sponsor: "E2E" }]).select("id").single(), "study").data.id;
  siteId = must(await svc.from("sites").insert([{ org_id: orgId, site_name: `E2E Site ${run}`, site_code: "101", pi_name: "Dr Pat Lee", status: "Active" }]).select("id").single(), "site").data.id;
  must(await svc.from("site_studies").insert([{ site_id: siteId, study_id: studyId, org_id: orgId, status: "Active" }]), "site study");
  participantId = must(await svc.from("participants").insert([{ org_id: orgId, study_id: studyId, site_id: siteId, participant_code: code,
    full_name: "Dana Detail", email: `e2e-p65-p-${run}@example.test`, phone: "555-0100", status: "enrolled", enrolled_at: days(-6) }]).select("id").single(), "participant").data.id;
  otherId = must(await svc.from("participants").insert([{ org_id: orgId, study_id: studyId, site_id: siteId, participant_code: `Q-${run}`,
    full_name: "Other Person", email: `e2e-p65-q-${run}@example.test`, status: "screening" }]).select("id").single(), "other").data.id;
  instrumentId = must(await svc.from("instruments").insert([{ org_id: orgId, name: `Evening diary ${run}` }]).select("id").single(), "instrument").data.id;
  versionId = must(await svc.from("instrument_versions").insert([{ instrument_id: instrumentId, version_label: "1" }]).select("id").single(), "version").data.id;
  must(await svc.rpc("p360_apply_questionnaire", { p_version: versionId, p_q: { resourceType: "Questionnaire", item: [
    { linkId: "ok", type: "boolean", required: true, text: "Did you take your medicine?" }] } }), "questionnaire");
  must(await svc.from("instrument_versions").update({ status: "published", published_at: new Date().toISOString() }).eq("id", versionId), "publish");
  // One done, one missed, one upcoming.
  for (const [d, status] of [[-3, "completed"], [-2, "missing"], [2, "scheduled"]]) {
    const a = must(await svc.from("participant_activities").insert([{ participant_id: participantId, study_id: studyId, instrument_version_id: versionId,
      activity_type: "diary", status, window_start: days(d), window_end: days(d + 0.25), missing_at: status === "missing" ? days(d + 0.3) : null,
      completed_at: status === "completed" ? days(d + 0.1) : null }]).select("id").single(), "window").data.id;
    if (status === "completed") must(await svc.from("participant_responses").insert([{ participant_id: participantId, activity_id: a, instrument_version_id: versionId,
      payload: { ok: true }, entered_at_device: days(d + 0.1), received_at_server: days(d + 0.1), submitted_offline: false }]), "response");
  }
  // An AE for the other participant must not show on this participant's page.
  must(await svc.from("ae_reports").insert([{ org_id: orgId, site_id: siteId, study_id: studyId, participant_id: otherId, ae_number: `AE-OTHER-${run}`, description: "Other person's headache", severity: "Mild", relatedness: "Unrelated", is_serious: false, status: "Open" }]), "other ae");

  await startServer();
  browser = await chromium.launch({ channel: "chrome" });
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 950 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });
  await page.goto(`${BASE}/site360/login`, { waitUntil: "networkidle", timeout: 180000 });
  await page.fill('input[type="email"]', coord.email);
  await page.fill('input[type="password"]', coord.password);
  await page.getByRole("button", { name: /sign in/i }).first().click();
  await page.waitForURL((u) => /\/site360/.test(u.pathname) && !u.pathname.includes("login"), { timeout: 60000 });
  await page.waitForLoadState("networkidle");

  // Supply item with stock (through the API, as a coordinator would).
  const api = async (path, body) => page.evaluate(async ([p, b]) => {
    const key = Object.keys(localStorage).find((k) => k.endsWith("-auth-token"));
    const token = key ? JSON.parse(localStorage.getItem(key)).access_token : "";
    const r = await fetch(`/api/v1${p}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(b) });
    return { status: r.status, body: await r.json().catch(() => null) };
  }, [path, body]);
  const added = await api("/site360/supplies", { study: studyId, item_name: "Study drug 10 mg", lot_number: "L-1", expiry_date: null, storage_condition: "", unit: "tablets" });
  itemId = added.body?.id;
  check(added.status === 201 || added.status === 200, `supply item added through the API (${added.status})`);
  const rec = await api(`/site360/supplies/${itemId}/transactions`, { type: "Received", quantity: 30, event_date: new Date().toISOString().slice(0, 10), participant_id: null, notes: "", reason: "" });
  check(rec.status === 201 || rec.status === 200, `stock received (${rec.status})`);

  // Participants list: the code opens the participant's page.
  await page.goto(`${BASE}/site360/studies/${studyId}/participants`, { waitUntil: "networkidle", timeout: 120000 });
  await page.getByRole("button", { name: `Open ${code}` }).click();
  await page.waitForURL(new RegExp(`/site360/studies/${studyId}/participants/${participantId}$`), { timeout: 30000 });
  check(true, "address is /participants/<participant>");
  await page.getByRole("heading", { name: code }).waitFor({ timeout: 30000 });
  check(await page.getByText("Dana Detail").first().isVisible(), "header shows the name");
  check(await page.getByText("555-0100").isVisible(), "header shows the phone");
  await page.getByText("Did you take your medicine?").count(); // timeline is loaded async
  await page.getByRole("tabpanel").getByText(`Evening diary ${run}`).first().waitFor({ timeout: 30000 });
  check(await page.getByRole("tabpanel").locator("tbody tr").count() === 3, "diary tab lists the 3 windows");
  check(await page.getByRole("tabpanel").getByText("Missed").isVisible(), "a missed window is marked Missed");
  const missedFact = page.getByRole("button", { name: /Missed entries/ });
  check(/Missed entries\s*1/.test(await missedFact.innerText()), "key facts: 1 missed entry");
  const tools = await page.getByRole("link", { name: "Open diary tools" }).getAttribute("href");
  check(!!tools && tools.includes(`participant=${participantId}`) && tools.includes(`study=${studyId}`), "Open diary tools opens Diary follow-up on this participant");
  await shot(page, "1-diary");

  // Direct link works after a reload (bookmark).
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("heading", { name: code }).waitFor({ timeout: 30000 });
  check(true, "the participant page opens from its address");

  // Safety: report an AE with the participant filled in.
  await page.getByRole("tab", { name: "Safety" }).click();
  check(await page.getByText("Other person's headache").count() === 0, "another participant's AE is not shown");
  await page.getByRole("button", { name: "Report AE" }).click();
  const sel = page.getByRole("combobox", { name: "Participant", exact: true });
  check(await sel.inputValue() === participantId, "AE form opens with this participant chosen");
  await page.getByPlaceholder("Describe the adverse event...").fill(`Nausea ${run}`);
  await shot(page, "2-ae-form");
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByText(`Nausea ${run}`).waitFor({ timeout: 30000 });
  await page.waitForTimeout(1000);
  const aes = must(await svc.from("ae_reports").select("participant_id").eq("description", `Nausea ${run}`), "ae").data;
  check(aes.length === 1 && aes[0].participant_id === participantId, `the AE is saved once, with the participant (${aes.length} saved)`);
  check(/Open AEs\s*1/.test(await page.getByRole("button", { name: /Open AEs/ }).innerText()), "key facts: 1 open AE");
  await shot(page, "3-safety");

  // IP: record a dispense for this participant (participant fixed, only dispense or return).
  await page.getByRole("tab", { name: "IP" }).click();
  check(await page.getByText("Nothing given to or returned by this participant yet.").isVisible(), "IP tab empty state");
  await page.getByRole("button", { name: /Study drug 10 mg/ }).click();
  const dlg = page.getByRole("dialog", { name: "Record for Study drug 10 mg" });
  await dlg.waitFor();
  const types = await dlg.locator("#tx-type option").allInnerTexts();
  check(types.join(",") === "Dispensed,Returned", `only dispense or return offered (${types.join(", ")})`);
  check(await dlg.locator("#tx-p").count() === 0 && await dlg.getByText(code).isVisible(), "participant is fixed, not a choice");
  await dlg.locator("#tx-qty").fill("2");
  await dlg.getByRole("button", { name: "Record dispensed" }).click();
  await page.getByText(`Dispensed recorded for ${code}.`).waitFor({ timeout: 30000 });
  check(await page.getByRole("tabpanel").getByText("Dispensed").first().isVisible(), "the dispense shows in the IP tab");
  const txn = must(await svc.from("ip_transactions").select("participant_id, balance_after").eq("item_id", itemId).eq("txn_type", "Dispensed").single(), "txn").data;
  check(txn.participant_id === participantId && Number(txn.balance_after) === 28, "dispense is linked to the participant, balance 28");
  await shot(page, "4-ip");

  // Status change from the header, then History shows it with the reason.
  await page.getByRole("button", { name: `Change status of ${code}` }).click();
  const sd = page.getByRole("dialog", { name: "Change participant status" });
  await sd.locator("select").selectOption("active");
  await sd.locator("textarea").fill("First dosing visit done");
  await sd.getByRole("button", { name: "Change to Active" }).click();
  await sd.waitFor({ state: "detached", timeout: 30000 }).catch(() => {});
  await page.getByText("Active", { exact: true }).first().waitFor({ timeout: 30000 });
  await page.getByRole("tab", { name: "History" }).click();
  await page.getByRole("tabpanel").getByText("Participant status changed").first().waitFor({ timeout: 30000 });
  check(await page.getByRole("tabpanel").getByText(/Enrolled to Active · Reason: First dosing visit done/).isVisible(), "History shows the status change with its reason");
  await shot(page, "5-history");

  // Back to the list; Safety Reporting's AE form needs a participant.
  await shot(page, "5-history");
  await page.locator("button:has(.ti-chevron-left)", { hasText: "Participants" }).click();
  await page.waitForURL(new RegExp(`/site360/studies/${studyId}/participants$`), { timeout: 30000 });
  check(true, "back to the Participants list");
  await page.goto(`${BASE}/site360/studies/${studyId}/safety`, { waitUntil: "networkidle", timeout: 120000 });
  await page.getByRole("button", { name: "Report AE" }).click();
  check(await page.getByRole("combobox", { name: "Participant", exact: true }).inputValue() === "", "Safety Reporting AE form starts with no participant");
  check(await page.getByText("Choose the participant who had the event.").isVisible(), "it asks for the participant");
  await page.getByPlaceholder("Describe the adverse event...").fill(`No participant ${run}`);
  await page.getByRole("button", { name: "Save" }).click();
  await page.waitForTimeout(1500);
  const none = must(await svc.from("ae_reports").select("id").eq("description", `No participant ${run}`), "no-p ae").data;
  check(none.length === 0, "an AE without a participant is not saved");
  check(await page.getByRole("columnheader", { name: "Participant" }).isVisible(), "the AE list has a Participant column");
  await shot(page, "6-safety-list");

  // An unknown participant id shows a message, not a crash.
  await page.goto(`${BASE}/site360/studies/${studyId}/participants/${randomUUID()}`, { waitUntil: "networkidle", timeout: 120000 });
  await page.getByText(/This participant does not exist/).waitFor({ timeout: 30000 });
  check(true, "unknown participant shows a message");

  check(errors.length === 0, `no page errors${errors.length ? `: ${errors.join(" | ")}` : ""}`);
} catch (e) {
  console.error("E2E aborted:", e);
  failures.push(String(e?.message ?? e));
} finally {
  if (browser) await browser.close();
  for (const pid of [participantId, otherId].filter(Boolean)) {
    for (const t of ["p360_followups", "p360_pi_reviews", "p360_audit_trail", "participant_responses", "participant_activities"]) await svc.from(t).delete().eq("participant_id", pid);
  }
  if (studyId) {
    await svc.from("ae_reports").delete().eq("study_id", studyId);
    await svc.from("ip_transactions").delete().eq("study_id", studyId);
    await svc.from("ip_inventory").delete().eq("study_id", studyId);
    await svc.from("site360_audit_trail").delete().eq("study_id", studyId);
  }
  for (const pid of [participantId, otherId].filter(Boolean)) await svc.from("participants").delete().eq("id", pid);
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
