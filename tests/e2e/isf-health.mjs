// End-to-end ISF Phase 3 (docs/isf/plan.md): the Dashboard's health, expiry, timeliness and protocol amendment
// checklist, starting a Not Applicable reassessment from an amendment, and raising/resolving a query through the API.
// Records are set up through the real ISF API as the coordinator. Real browser, DEV Supabase only.
// Usage: start `next dev -p 3100` with .env.dev loaded, then: node tests/e2e/isf-health.mjs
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
const coord = { email: `e2e-isfh-${run}@example.test`, password: `Pw-${randomUUID()}` };
mkdirSync("test-screenshots", { recursive: true });
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
const day = (offset) => { const d = new Date(Date.now() + offset * 86_400_000); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10); };
let orgId, siteId, studyId, browser, userId;

try {
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-isfh-${run}`, type: "Site" }]).select("id").single(), "org").data.id;
  userId = must(await svc.auth.admin.createUser({ email: coord.email, password: coord.password, email_confirm: true }), "user").data.user.id;
  must(await svc.from("user_roles").insert([{ user_id: userId, org_id: orgId, role: "Site Coordinator", email: coord.email, full_name: "Casey Coord", is_active: true }]), "role");
  studyId = must(await svc.from("studies").insert([{ org_id: orgId, user_id: userId, study_id: `E2ISFH-${run}`, status: "Active", protocol: "ISF health", phase: "Phase II", sponsor: "E2E" }]).select("id").single(), "study").data.id;
  siteId = must(await svc.from("sites").insert([{ org_id: orgId, site_name: `E2E Health ${run}`, site_code: "202", pi_name: "Dr Pat Lee", status: "Active" }]).select("id").single(), "site").data.id;
  must(await svc.from("site_studies").insert([{ site_id: siteId, study_id: studyId, org_id: orgId, status: "Active" }]), "site study");

  // Set up through the real API as the coordinator.
  const user = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  const { data: session } = must(await user.auth.signInWithPassword(coord), "sign in");
  const api = async (path, body) => {
    const res = await fetch(`${BASE}/api/v1/isf${path}`, { method: body ? "POST" : "GET", headers: { Authorization: `Bearer ${session.session.access_token}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const json = await res.json();
    if (!res.ok) throw new Error(`${path}: ${JSON.stringify(json)}`);
    return json;
  };
  const indexId = (await api("/index", { site_id: siteId, study_id: studyId })).index_id;
  const { data: items } = await svc.from("isf_index_items").select("id, subartifact_code").eq("index_id", indexId);
  const itemId = (code) => items.find((i) => i.subartifact_code === code).id;
  const file = async (code, title, fields) => {
    const staging = `${siteId}/staging/${userId}/${randomUUID()}/x.pdf`;
    must(await user.storage.from("isf-documents").upload(staging, new Blob([`${title} ${run}`], { type: "application/pdf" })), "upload");
    const receipt = await api("/uploads", { site_id: siteId, study_id: studyId, staging_path: staging, file_name: `${title}.pdf` });
    return (await api("/records", { item_id: itemId(code), receipt_id: receipt.receipt_id, title, ...fields })).record_id;
  };
  await file("ISF_02.04.02-01", "Protocol amendment 2", { received_date: day(-2) });
  await file("ISF_05.02.01-02", "IRB approval of amendment 2", { received_date: day(0) });
  await file("ISF_07.06.01-03", "PI medical licence", { received_date: day(0), record_label: "Dr Pat Lee", expiry_date: day(10) });
  await file("ISF_07.03.03-01", "Confidentiality agreement", { received_date: day(-28) });
  // Something Not Applicable so a reassessment has work to do (approved by the service role for the set-up).
  await svc.from("isf_index_items").update({ applicability: "Not Applicable", na_rationale: "Drug study; no device", na_proposed_by: userId, na_approved_by: userId, na_approved_at: new Date().toISOString() })
    .eq("index_id", indexId).eq("artifact_code", "ISF_07.03.08");

  browser = await chromium.launch({ channel: "chrome" });
  const page = await (await browser.newContext({ viewport: { width: 1500, height: 1100 } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });
  await page.goto(`${BASE}/site360/login`, { waitUntil: "networkidle", timeout: 120000 });
  await page.fill('input[type="email"]', coord.email);
  await page.fill('input[type="password"]', coord.password);
  await page.getByRole("button", { name: /sign in/i }).first().click();
  await page.waitForURL(/\/site360(\/)?$/, { timeout: 60000 }).catch(() => {});
  await page.goto(`${BASE}/site360/isf`, { waitUntil: "networkidle", timeout: 120000 });

  await page.getByText("ISF health score").waitFor({ timeout: 60000 });
  const timelyTile = page.getByRole("button", { name: /Filed within 5 business days/ });
  check(await timelyTile.isVisible(), "timeliness tile shown");
  check((await timelyTile.innerText()).includes("75%"), "3 of 4 records filed on time = 75%");
  check(await page.getByText("Expires in 10 days").first().isVisible(), "licence shows 'Expires in 10 days'");
  check(await page.getByText("Core placeholders with nothing filed").first().isVisible(), "missing Core shown as a reason");
  const checklist = page.locator("div", { hasText: "For each amendment filed under ISF_02.04.02" }).filter({ hasText: "Not Applicable items reassessed" }).last();
  const checklistText = await checklist.innerText();
  check(checklistText.includes("Filed: IRB approval of amendment 2"), "amendment checklist ticks the IRB decision filed after it");
  check(checklistText.includes("ISF_07.03.11 Protocol Amendment Signature Page"), "amendment checklist lists the missing signature page");
  if (!checklistText.includes("Filed: IRB approval")) console.log(`checklist text: ${checklistText.slice(0, 600)}`);
  await page.screenshot({ path: "test-screenshots/e2e-isf-health-1-dashboard.png", fullPage: true });

  await page.getByRole("button", { name: "Start reassessment" }).click();
  const dlg = page.locator('div[role="dialog"][aria-label="Reassess Not Applicable items"]');
  await dlg.getByRole("button", { name: "Start reassessment" }).click();
  await dlg.waitFor({ state: "detached", timeout: 30000 });
  await page.getByText("Not Applicable items reassessed (ISF Plan 8.1)").waitFor();
  const { data: flagged } = await svc.from("isf_index_items").select("reassess_due, reassess_reason").eq("index_id", indexId).eq("artifact_code", "ISF_07.03.08");
  check(flagged.length === 2 && flagged.every((i) => i.reassess_due && /Protocol amendment 2/.test(i.reassess_reason)), "reassessment flags the Not Applicable items with the amendment as reason");
  check(await page.getByRole("button", { name: "Start reassessment" }).count() === 0, "checklist shows the reassessment as done");

  await page.getByRole("button", { name: /Queries/ }).click();
  await page.getByRole("button", { name: "+ New query" }).click();
  const q = page.locator('div[role="dialog"][aria-label="New query"]');
  await q.locator("textarea").fill(`Licence copy is unsigned ${run}`);
  await q.getByRole("button", { name: "Add query" }).click();
  await page.getByText(`Licence copy is unsigned ${run}`).waitFor({ timeout: 30000 });
  await page.getByRole("button", { name: "Resolve…" }).click();
  const r = page.locator('div[role="dialog"][aria-label="Resolve query"]');
  await r.locator("textarea").fill("Signed copy filed as version 2");
  await r.getByRole("button", { name: "Resolve" }).click();
  await r.waitFor({ state: "detached", timeout: 30000 });
  const { data: qrow } = await svc.from("isf_queries").select("status, response, raised_by, resolved_at").eq("site_id", siteId).single();
  check(qrow.status === "Resolved" && qrow.response === "Signed copy filed as version 2" && qrow.raised_by === userId && !!qrow.resolved_at, "query raised and resolved through the API with server stamps");
  check(errors.length === 0, `no page errors or browser dialogs ${JSON.stringify(errors)}`);
} catch (e) {
  failures.push(e.message.split("\n")[0]);
  console.log(`FAIL ${e.message}`);
  for (const ctx of browser?.contexts() ?? []) for (const pg of ctx.pages()) await pg.screenshot({ path: "test-screenshots/e2e-isf-health-error.png", fullPage: true }).catch(() => {});
} finally {
  if (browser) await browser.close().catch(() => {});
  if (userId) await svc.from("user_roles").update({ is_active: false }).eq("user_id", userId);
  const { data } = await svc.from("isf_upload_receipts").select("path").eq("site_id", siteId ?? "00000000-0000-0000-0000-000000000000");
  if (data?.length) await svc.storage.from("isf-documents").remove(data.map((x) => x.path));
  console.log("cleaned up");
  if (failures.length) { console.log(`\n${failures.length} FAILED`); process.exitCode = 1; } else console.log("\nALL PASSED");
}
