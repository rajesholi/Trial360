// End-to-end ISF Phase 5 (docs/isf/plan.md): restricted sections, training before filing and the access review in
// Settings, as the ISF owner (coordinator) and as site staff (a CRA study member). Real browser, DEV Supabase only.
// Usage: start `next dev -p 3100` with .env.dev loaded, then: node tests/e2e/isf-controls.mjs
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";
process.loadEnvFile(".env.dev");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!url.includes("ikjusswwskrkjwxovgza")) throw new Error("not dev");
const svc = createClient(url, process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const BASE = "http://localhost:3100";
const run = randomUUID().slice(0, 8);
const coord = { email: `e2e-isfc-${run}@example.test`, password: `Pw-${randomUUID()}` };
const cra = { email: `e2e-isfc-cra-${run}@example.test`, password: `Pw-${randomUUID()}` };
mkdirSync("test-screenshots", { recursive: true });
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
let orgId, siteId, studyId, browser;
const userIds = [];

async function signIn(who) {
  const page = await (await browser.newContext({ viewport: { width: 1500, height: 1100 } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });
  await page.goto(`${BASE}/site360/login`, { waitUntil: "networkidle", timeout: 120000 });
  await page.fill('input[type="email"]', who.email);
  await page.fill('input[type="password"]', who.password);
  await page.getByRole("button", { name: /sign in/i }).first().click();
  await page.waitForURL(/\/site360(\/)?$/, { timeout: 60000 }).catch(() => {});
  await page.goto(`${BASE}/site360/isf`, { waitUntil: "networkidle", timeout: 120000 });
  await page.getByText("ISF health score").waitFor({ timeout: 60000 });
  return { page, errors };
}

try {
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-isfc-${run}`, type: "Site" }]).select("id").single(), "org").data.id;
  const coordId = must(await svc.auth.admin.createUser({ email: coord.email, password: coord.password, email_confirm: true }), "user").data.user.id;
  const craId = must(await svc.auth.admin.createUser({ email: cra.email, password: cra.password, email_confirm: true }), "cra").data.user.id;
  userIds.push(coordId, craId);
  must(await svc.from("user_roles").insert([
    { user_id: coordId, org_id: orgId, role: "Site Coordinator", email: coord.email, full_name: "Casey Coord", is_active: true },
    { user_id: craId, org_id: orgId, role: "CRA", email: cra.email, full_name: "Robin Monitor", is_active: true },
  ]), "roles");
  studyId = must(await svc.from("studies").insert([{ org_id: orgId, user_id: coordId, study_id: `E2ISFC-${run}`, status: "Active", protocol: "ISF controls", phase: "Phase II", sponsor: "E2E" }]).select("id").single(), "study").data.id;
  must(await svc.from("study_members").insert([{ org_id: orgId, study_id: studyId, user_id: craId, email: cra.email, full_name: "Robin Monitor", role: "CRA", is_active: true }]), "member");
  siteId = must(await svc.from("sites").insert([{ org_id: orgId, site_name: `E2E Controls ${run}`, site_code: "303", pi_name: "Dr Pat Lee", status: "Active" }]).select("id").single(), "site").data.id;
  must(await svc.from("site_studies").insert([{ site_id: siteId, study_id: studyId, org_id: orgId, status: "Active" }]), "site study");

  // A signed consent and an IRB approval, filed through the real API as the coordinator.
  const asUser = async (who) => {
    const client = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
    const { data } = must(await client.auth.signInWithPassword(who), "sign in");
    const api = async (path, body) => {
      const res = await fetch(`${BASE}/api/v1/isf${path}`, { method: body ? "POST" : "GET", headers: { Authorization: `Bearer ${data.session.access_token}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
      return { status: res.status, body: await res.json() };
    };
    return { client, api, id: data.user.id };
  };
  const c = await asUser(coord);
  const indexId = (await c.api("/index", { site_id: siteId, study_id: studyId })).body.index_id;
  const { data: items } = await svc.from("isf_index_items").select("id, subartifact_code").eq("index_id", indexId);
  const itemId = (code) => items.find((i) => i.subartifact_code === code).id;
  const file = async (u, code, title) => {
    const staging = `${siteId}/staging/${u.id}/${randomUUID()}/x.pdf`;
    must(await u.client.storage.from("isf-documents").upload(staging, new Blob([`${title} ${run}`], { type: "application/pdf" })), "upload");
    const receipt = await u.api("/uploads", { site_id: siteId, study_id: studyId, staging_path: staging, file_name: `${title}.pdf` });
    if (!receipt.body.receipt_id) throw new Error(`upload ${title}: ${JSON.stringify(receipt)}`);
    return u.api("/records", { item_id: itemId(code), receipt_id: receipt.body.receipt_id, title });
  };
  const consent = await file(c, "ISF_03.02.01-08", "Signed ICF participant 001");
  await file(c, "ISF_05.02.01-02", "IRB initial approval");

  browser = await chromium.launch({ channel: "chrome" });

  // --- The ISF owner -------------------------------------------------------------------------------------------
  const { page, errors } = await signIn(coord);
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByText("Restricted sections").waitFor({ timeout: 30000 });
  check(await page.getByText("ISF_03.02 Participant Consent").first().isVisible() || await page.getByText(/ISF_03\.02 /).first().isVisible(), "Settings lists ISF_03.02 as restricted");
  check(await page.getByText(/ISF_13\.04 /).first().isVisible(), "Settings lists ISF_13.04 as restricted");
  check(await page.getByText("Robin Monitor").isVisible(), "people list shows the CRA study member");
  await page.screenshot({ path: "test-screenshots/e2e-isf-controls-1-settings.png", fullPage: true });

  // Record own training, then require training.
  await page.getByRole("button", { name: "Record training…" }).first().click();
  let dlg = page.locator('div[role="dialog"][aria-label="Record ISF training"]');
  await dlg.getByLabel("Person").selectOption({ label: `Casey Coord (${coord.email}) · Site Coordinator` });
  await dlg.getByLabel("Training").fill("ISF Plan v1 and ISF360 filing");
  await dlg.getByRole("button", { name: "Record training" }).click();
  await dlg.waitFor({ state: "detached", timeout: 30000 });
  await page.getByRole("button", { name: "Require…" }).click();
  dlg = page.locator('div[role="dialog"][aria-label="Require ISF training before filing"]');
  check(await dlg.getByText(/1 of 2 people with access have none yet/).waitFor({ timeout: 10000 }).then(() => true, () => false), "require dialog says who is not trained yet");
  await dlg.locator("textarea").fill("ISF Plan v1 section 6");
  await dlg.getByRole("button", { name: "Require training" }).click();
  await dlg.waitFor({ state: "detached", timeout: 30000 });
  check(await page.getByText("Required", { exact: true }).waitFor({ timeout: 30000 }).then(() => true, () => false), "training shows as required");

  // Record an access review.
  await page.getByRole("button", { name: "Record a review…" }).click();
  dlg = page.locator('div[role="dialog"][aria-label="Record an access review"]');
  await dlg.locator("textarea").fill(`Checked against the delegation log ${run}`);
  await dlg.getByRole("button", { name: "Record review" }).click();
  await dlg.waitFor({ state: "detached", timeout: 30000 });
  await page.getByText(`Checked against the delegation log ${run}`).waitFor({ timeout: 30000 });
  const { data: review } = await svc.from("isf_access_reviews").select("reviewed_by, people, next_due").eq("index_id", indexId).single();
  check(review.reviewed_by === coordId && review.people.length === 2, "access review saved with a snapshot of both people");

  // The ISF Index marks the restricted section; the owner can see the consent.
  await page.locator("aside").getByRole("button", { name: "ISF Index" }).click();
  await page.getByRole("button", { name: /^03 / }).click();
  check(await page.getByText(/Restricted to .*Site Coordinator/).first().isVisible(), "ISF Index marks the restricted section for the owner");
  await page.screenshot({ path: "test-screenshots/e2e-isf-controls-2-index-owner.png", fullPage: true });
  check(errors.length === 0, `owner: no page errors or browser dialogs ${JSON.stringify(errors)}`);

  // --- Site staff (CRA) ----------------------------------------------------------------------------------------
  const s = await asUser(cra);
  const hidden = await s.client.from("isf_documents").select("id").eq("id", consent.body.record_id);
  check(hidden.data?.length === 0 && !!consent.body.record_id, `the CRA can't read the signed consent record${hidden.data?.length === 0 ? '' : ` ${JSON.stringify(hidden)}`}`);
  const untrained = await file(s, "ISF_05.02.01-02", "IRB continuing review");
  check(untrained.status === 403 && /training must be recorded/.test(untrained.body.error?.message ?? ""), `the untrained CRA can't file while training is required${untrained.status === 403 ? '' : ` ${JSON.stringify(untrained)}`}`);

  const staff = await signIn(cra);
  await staff.page.locator("aside").getByRole("button", { name: "ISF Index" }).click();
  await staff.page.getByRole("button", { name: /^03 / }).click();
  check(await staff.page.getByText(/records are hidden from your role/).first().isVisible(), "ISF Index tells the CRA the section's records are hidden");
  await staff.page.getByRole("button", { name: "Settings" }).click();
  await staff.page.getByText("Restricted sections").waitFor({ timeout: 30000 });
  check(await staff.page.getByRole("button", { name: "Record a review…" }).count() === 0, "the CRA gets no buttons to change controls");
  await staff.page.screenshot({ path: "test-screenshots/e2e-isf-controls-3-settings-cra.png", fullPage: true });
  check(staff.errors.length === 0, `CRA: no page errors or browser dialogs ${JSON.stringify(staff.errors)}`);
} catch (e) {
  failures.push(e.message.split("\n")[0]);
  console.log(`FAIL ${e.message}`);
  for (const ctx of browser?.contexts() ?? []) for (const pg of ctx.pages()) await pg.screenshot({ path: "test-screenshots/e2e-isf-controls-error.png", fullPage: true }).catch(() => {});
} finally {
  if (browser) await browser.close().catch(() => {});
  for (const id of userIds) await svc.from("user_roles").update({ is_active: false }).eq("user_id", id);
  const { data } = await svc.from("isf_upload_receipts").select("path").eq("site_id", siteId ?? "00000000-0000-0000-0000-000000000000");
  if (data?.length) await svc.storage.from("isf-documents").remove(data.map((x) => x.path));
  console.log("cleaned up");
  if (failures.length) { console.log(`\n${failures.length} FAILED`); process.exitCode = 1; } else console.log("\nALL PASSED");
}
