// Part 65b (docs/part65-plan.md): consent tracking in a real browser (DEV Supabase only). A coordinator enrolls a
// participant with the consent they signed (form picked from the ISF), sees it on the list and the participant page,
// asks for re-consent to a new form version, records the re-consent, and records a withdrawal of consent.
// Usage: start a DEV-pointed server, then: E2E_BASE=http://localhost:3101 node tests/e2e/site360-consent.mjs
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";
process.loadEnvFile(".env.dev");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!url.includes("ikjusswwskrkjwxovgza")) throw new Error("not dev");
const svc = createClient(url, process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const BASE = process.env.E2E_BASE ?? "http://localhost:3100";
const run = randomUUID().slice(0, 8);
const coord = { email: `e2e-c65-${run}@example.test`, password: `Pw-${randomUUID()}` };
const code = `C-${run}`;
mkdirSync("test-screenshots", { recursive: true });
const shot = (p, n) => p.screenshot({ path: `test-screenshots/e2e-p65b-${n}.png`, fullPage: true });
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
const iso = (d) => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10);
let browser;

try {
  const orgId = must(await svc.from("organizations").insert([{ name: `e2e-c65-${run}`, type: "Site" }]).select("id").single(), "org").data.id;
  const userId = must(await svc.auth.admin.createUser({ email: coord.email, password: coord.password, email_confirm: true }), "user").data.user.id;
  must(await svc.from("user_roles").insert([{ user_id: userId, org_id: orgId, role: "Site Coordinator", email: coord.email, full_name: "Casey Coord", is_active: true }]), "role");
  const studyId = must(await svc.from("studies").insert([{ org_id: orgId, user_id: userId, study_id: `C65-${run}`, status: "Active", protocol: "Consent E2E", phase: "Phase II", sponsor: "E2E" }]).select("id").single(), "study").data.id;
  const siteId = must(await svc.from("sites").insert([{ org_id: orgId, site_name: `E2E Consent ${run}`, site_code: "101", pi_name: "Dr Pat Lee", status: "Active" }]).select("id").single(), "site").data.id;
  must(await svc.from("site_studies").insert([{ site_id: siteId, study_id: studyId, org_id: orgId, status: "Active" }]), "site study");

  // Two approved blank ICF versions in the ISF, filed through the API as the coordinator.
  const user = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  const session = must(await user.auth.signInWithPassword(coord), "sign in").data.session;
  const api = async (path, body) => {
    const res = await fetch(`${BASE}/api/v1${path}`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify(body) });
    const json = await res.json();
    if (!res.ok) throw new Error(`${path}: ${res.status} ${JSON.stringify(json)}`);
    return json;
  };
  const indexId = (await api("/isf/index", { site_id: siteId, study_id: studyId })).index_id;
  const items = must(await svc.from("isf_index_items").select("id, subartifact_code").eq("index_id", indexId).in("subartifact_code", ["ISF_03.03.01-01", "ISF_03.03.01-06"]), "items").data;
  const item = Object.fromEntries(items.map((i) => [i.subartifact_code, i.id]));
  const file = async (codeKey, title) => {
    const staging = `${siteId}/staging/${userId}/${run}-${randomUUID().slice(0, 6)}/icf.txt`;
    must(await user.storage.from("isf-documents").upload(staging, new Blob([title], { type: "text/plain" }), { contentType: "text/plain" }), "upload");
    const receipt = await api("/isf/uploads", { site_id: siteId, study_id: studyId, staging_path: staging, file_name: "icf.txt" });
    return (await api("/isf/records", { item_id: item[codeKey], receipt_id: receipt.receipt_id, title })).record_id;
  };
  const v1 = await file("ISF_03.03.01-01", "Main ICF");
  const v2 = await file("ISF_03.03.01-06", "Main ICF amendment 2");
  // Approval is an e-signature in the product; the fixture sets it directly (service role, DEV only).
  must(await svc.from("isf_documents").update({ status: "Approved", version: "1.0", effective_date: iso(-30) }).eq("id", v1), "approve v1");
  must(await svc.from("isf_documents").update({ status: "Approved", version: "2.0", effective_date: iso(-1) }).eq("id", v2), "approve v2");

  browser = await chromium.launch({ channel: "chrome" });
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 950 } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });
  await page.goto(`${BASE}/site360/login`, { waitUntil: "networkidle", timeout: 120000 });
  await page.fill('input[type="email"]', coord.email);
  await page.fill('input[type="password"]', coord.password);
  await page.getByRole("button", { name: /sign in/i }).first().click();
  await page.waitForURL((u) => /\/site360/.test(u.pathname) && !u.pathname.includes("login"), { timeout: 60000 });
  await page.goto(`${BASE}/site360/studies/${studyId}/participants`, { waitUntil: "networkidle", timeout: 120000 });

  // Enroll with consent.
  await page.getByRole("button", { name: "+ Enroll Participant" }).click();
  const enroll = page.locator('div[role="dialog"][aria-label="Enroll new participant"]');
  await enroll.getByLabel("Full name").fill("Robin Consent");
  await enroll.getByLabel("Participant code").fill(code);
  await enroll.getByLabel("Email").fill(`e2e-c65-p-${run}@example.test`);
  const add = enroll.getByRole("button", { name: "Add participant" });
  check(await add.isDisabled(), "Add participant stays disabled until the consent is filled in");
  await enroll.getByLabel("Consent form (from the ISF)").selectOption(v1);
  await enroll.getByLabel("Date signed").fill(iso(-2));
  await enroll.getByLabel("Consent taken by").fill("Casey Coord");
  check(await enroll.getByText("What happens next:").isVisible(), "enroll dialog says what happens next");
  await add.click();
  await enroll.waitFor({ state: "detached", timeout: 30000 });
  await page.getByText(`${code} added in Screening with their signed consent on record.`).waitFor({ timeout: 30000 });
  const p = must(await svc.from("participants").select("id, status").eq("participant_code", code).single(), "participant").data;
  check(p.status === "screening", "participant saved in Screening");
  const row = page.locator("tr", { has: page.getByRole("button", { name: `Open ${code}` }) });
  await row.getByText("1.0").waitFor({ timeout: 30000 });
  check(true, "Consent column shows the signed form version 1.0");
  await shot(page, "list");

  // Ask for re-consent to version 2.0.
  await page.getByRole("button", { name: "Ask to re-consent" }).click();
  const ask = page.locator('div[role="dialog"][aria-label="Ask participants to re-consent"]');
  await ask.getByLabel("New consent form version (from the ISF)").selectOption(v2);
  await ask.getByRole("checkbox", { name: new RegExp(code) }).check();
  await ask.getByLabel("Reason").fill("IRB approved amendment 2; re-consent at next visit");
  await ask.getByRole("button", { name: "Ask 1 to re-consent" }).click();
  await ask.waitFor({ state: "detached", timeout: 30000 });
  await row.getByText("Re-consent needed").waitFor({ timeout: 30000 });
  check(true, "list shows Re-consent needed");

  // Participant page: Consent tab, record the re-consent.
  await page.getByRole("button", { name: `Open ${code}` }).click();
  await page.getByRole("tab", { name: "Consent" }).click();
  const tab = page.getByRole("tabpanel");
  await tab.getByText("Re-consent needed:").waitFor({ timeout: 30000 });
  check(await tab.getByText("Initial").isVisible(), "consent history shows the initial consent");
  await tab.getByRole("button", { name: "Record re-consent" }).first().click();
  const rec = page.locator('div[role="dialog"][aria-label="Record re-consent"]');
  check(await rec.getByLabel("Consent form (from the ISF)").inputValue() === v2, "re-consent opens on the requested form version");
  await rec.getByLabel("Date signed").fill(iso(0));
  await rec.getByLabel("Consent taken by").fill("Casey Coord");
  await rec.getByLabel("Why re-consent").fill("Amendment 2");
  await rec.getByRole("button", { name: "Record re-consent" }).click();
  await rec.waitFor({ state: "detached", timeout: 30000 });
  await tab.getByText("Re-consent recorded.").waitFor({ timeout: 30000 });
  // The page reloads the consent records after the save; wait for it.
  const closed = await tab.getByText("Re-consent needed:").waitFor({ state: "detached", timeout: 30000 }).then(() => true, () => false);
  check(closed, "re-consent request closed");
  check(await tab.getByText("Re-consent", { exact: true }).isVisible(), "consent history shows the re-consent");
  // The checks load after the consent records; wait for them.
  const checksOk = await tab.getByText("Consent is on record and nothing is dated before it.").waitFor({ timeout: 30000 }).then(() => true, () => false);
  if (!checksOk) console.log("CHECKS:", JSON.stringify((await tab.innerText()).split("Checks").pop().slice(0, 600)));
  check(checksOk, "checks pass");
  await shot(page, "consent-tab");

  // Withdrawal of consent from the status cell.
  await page.getByRole("button", { name: `Change status of ${code}` }).click();
  const st = page.locator('div[role="dialog"][aria-label="Change participant status"]');
  await st.getByLabel("New status").selectOption("withdrawn");
  check(await st.getByText("Stopped study treatment, still followed up").count() === 0, "a participant in Screening is only offered withdrawal of consent");
  await st.getByLabel("Withdrew consent for further follow-up").check();
  await st.getByLabel("Reason").fill("Participant no longer wishes to take part");
  check(await st.getByText(/reminders stop/).isVisible(), "withdrawal says the diary and reminders stop");
  await st.getByRole("button", { name: "Record withdrawal" }).click();
  await st.waitFor({ state: "detached", timeout: 30000 });
  const after = must(await svc.from("participants").select("status, withdrawal_type, withdrawn_at").eq("id", p.id).single(), "after").data;
  check(after.status === "withdrawn" && after.withdrawal_type === "consent_withdrawn" && after.withdrawn_at, "withdrawal saved with its kind");
  const audit = must(await svc.from("p360_audit_trail").select("action").eq("participant_id", p.id).order("created_at"), "audit").data.map((a) => a.action);
  check(JSON.stringify(audit) === JSON.stringify(["Participant added", "Consent recorded", "Re-consent requested", "Consent recorded", "Participant withdrawal recorded"]), `audit trail in order (${audit.join(", ")})`);
  await shot(page, "withdrawn");
  check(errors.length === 0, `no page errors (${errors.join(" | ")})`);
} catch (e) {
  console.error(e);
  failures.push(String(e));
} finally {
  await browser?.close();
  console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL PASSED");
  process.exit(failures.length ? 1 : 0);
}
