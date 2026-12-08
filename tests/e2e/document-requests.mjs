// Part 63b e2e: from a Missing expected record in the Navigator, request it from a site contact, see it listed as
// sent (DEV has no email key, so "Email not sent"), then cancel it with a reason.
// Run: next dev -p 3100 with .env.dev, then node tests/e2e/document-requests.mjs
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";
process.loadEnvFile(".env.dev");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL, anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!url.includes("ikjusswwskrkjwxovgza")) throw new Error("not dev");
const svc = createClient(url, process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const run = randomUUID().slice(0, 8);
const email = `e2e-${run}@example.test`, password = `Pw-${randomUUID()}`;
const shot = (n) => `test-screenshots/e2e-document-requests-${n}.png`;
const title = `PI CV site 101 (${run})`;
let orgId, userId, partyId, studyUuid, studyCode = `E2R-${run}`, page, browser;
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };

try {
  const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
  orgId = (await svc.from("organizations").insert([{ name: `e2e-${run}`, type: "Sponsor" }]).select("id").single()).data.id;
  userId = (await svc.auth.admin.createUser({ email, password, email_confirm: true })).data.user.id;
  must(await svc.from("user_roles").insert([{ user_id: userId, org_id: orgId, role: "TMF Lead", email, full_name: "E2E Lead", is_active: true }]), "user_roles");
  studyUuid = must(await svc.from("studies").insert([{ org_id: orgId, user_id: userId, study_id: studyCode, status: "Startup", protocol: "E2E", phase: "Phase II", sponsor: "E2E" }]).select("id").single(), "studies").data.id;
  const userDb = createClient(url, anon, { auth: { persistSession: false } });
  await userDb.auth.signInWithPassword({ email, password });
  must(await userDb.rpc("seed_study_tmf_config", { p_study_code: studyCode }), "seed");
  partyId = must(await svc.from("parties").insert([{ org_id: orgId, party_type: "site", name: `Site ${run}` }]).select("id").single(), "party").data.id;
  const countryId = must(await svc.from("study_countries").insert([{ org_id: orgId, study_id: studyUuid, country_code: "US" }]).select("id").single(), "country").data.id;
  const siteId = must(await svc.from("study_sites").insert([{ org_id: orgId, study_id: studyUuid, study_country_id: countryId, site_number: "101", site_party_id: partyId, display_name: "Atlanta Clinic" }]).select("id").single(), "site").data.id;
  must(await svc.from("placeholders").insert([{ org_id: orgId, study_id: studyUuid, artifact_num: "05.02.04", artifact_name: "Principal Investigator Curriculum Vitae", level: "site", study_country_id: countryId, study_site_id: siteId, title, due_date: "2026-01-15" }]), "placeholder");
  must(await svc.from("persons").insert([{ org_id: orgId, given_name: "Dana", family_name: "Coordinator", email: `coordinator-${run}@example.test` }]), "person");

  browser = await chromium.launch({ channel: "chrome" });
  const context = await browser.newContext({ viewport: { width: 1500, height: 950 } });
  page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });
  await page.goto("http://localhost:3100/platform", { waitUntil: "networkidle", timeout: 120000 });
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', password);
  await page.getByRole("button", { name: "Log in" }).click();

  await page.getByRole("button", { name: "TMF Navigator" }).waitFor({ timeout: 60000 });
  await page.getByRole("button", { name: "TMF Navigator" }).click();
  await page.getByText(title).first().waitFor({ timeout: 60000 });
  await page.getByText(title).first().click();
  await page.getByRole("button", { name: "Request from site" }).waitFor({ timeout: 30000 });
  await page.getByText("No requests sent yet").waitFor({ timeout: 30000 });
  check(true, "panel: empty state before any request");
  await page.getByRole("button", { name: "Request from site" }).click();
  const dlg = page.getByRole("dialog", { name: "Request documents from the site" });
  await dlg.waitFor();
  check(await dlg.getByRole("button", { name: "Send request" }).isDisabled(), "dialog: send disabled until a recipient is chosen");
  await dlg.getByLabel("Recipient").selectOption({ label: `Dana Coordinator · coordinator-${run}@example.test` });
  await dlg.getByRole("textbox", { name: /message/i }).or(dlg.locator("textarea")).first().fill("Please send this before the monitoring visit.");
  check(await dlg.getByText("What happens next:").isVisible(), "dialog: what-happens-next shown");
  await page.screenshot({ path: shot("1-dialog") });
  await dlg.getByRole("button", { name: "Send request" }).click();
  await page.getByText("the email could not be sent").waitFor({ timeout: 30000 });
  check(true, "sent: recorded, DEV has no email key so it reports Email not sent");
  await page.getByText("Email not sent").first().waitFor({ timeout: 30000 });
  check(true, "history: request listed with its status");
  await page.screenshot({ path: shot("2-sent") });

  await page.getByRole("button", { name: "Cancel request" }).first().click();
  await page.getByLabel("Reason for cancelling").fill("Sent to the wrong person");
  await page.getByRole("button", { name: "Cancel request" }).last().click();
  await page.getByText("Cancelled", { exact: true }).waitFor({ timeout: 30000 });
  check(true, "cancel: needs a reason and shows Cancelled");
  const { data: rq } = await svc.from("document_requests").select("status, change_reason, recipient_email").eq("org_id", orgId).single();
  check(rq.status === "cancelled" && rq.change_reason === "Sent to the wrong person", "database: request cancelled with the reason");
  await page.screenshot({ path: shot("3-cancelled") });
  check(errors.length === 0, `no page errors or dialogs (${errors.join("; ")})`);
} catch (e) {
  failures.push(e.message.split("\n")[0]);
  console.log(`FAIL ${e.message}`);
  if (page) await page.screenshot({ path: shot("error") }).catch(() => {});
} finally {
  if (browser) await browser.close().catch(() => {});
  if (orgId) {
    const { data: reqs } = await svc.from("document_requests").select("id").eq("org_id", orgId);
    const ids = (reqs ?? []).map((r) => r.id);
    if (ids.length) { await svc.from("document_request_items").delete().in("request_id", ids); await svc.from("document_requests").delete().in("id", ids); }
    await svc.from("placeholders").delete().eq("org_id", orgId);
    await svc.from("persons").delete().eq("org_id", orgId);
    await svc.from("study_sites").delete().eq("org_id", orgId);
    await svc.from("study_countries").delete().eq("org_id", orgId);
    if (partyId) await svc.from("parties").delete().eq("id", partyId);
    await svc.from("tmf_config").delete().eq("org_id", orgId);
    await svc.from("studies").delete().eq("org_id", orgId);
    await svc.from("user_roles").delete().eq("org_id", orgId);
  }
  if (userId) await svc.auth.admin.deleteUser(userId);
  if (orgId) await svc.from("organizations").delete().eq("id", orgId);
  console.log("cleaned up");
  if (failures.length) { console.log(`\n${failures.length} FAILED`); process.exitCode = 1; } else console.log("\nALL PASSED");
}
