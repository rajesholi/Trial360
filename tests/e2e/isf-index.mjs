// End-to-end ISF rebuild (docs/isf/plan.md Phases 1-2): a site coordinator starts the study's ISF (CDISC ISF RM v1.0),
// files a record to a placeholder, sends it for review and proposes an artifact as Not Applicable; the PI approves the
// record and signs the Not Applicable decision. Real browser, DEV Supabase only.
// Usage: start `next dev -p 3100` with .env.dev loaded, then: node tests/e2e/isf-index.mjs
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";
process.loadEnvFile(".env.dev");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!url.includes("ikjusswwskrkjwxovgza")) throw new Error("not dev");
const svc = createClient(url, process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const BASE = "http://localhost:3100";
const run = randomUUID().slice(0, 8);
const studyCode = `E2ISF-${run}`;
const coord = { email: `e2e-isf-c-${run}@example.test`, password: `Pw-${randomUUID()}` };
const pi = { email: `e2e-isf-p-${run}@example.test`, password: `Pw-${randomUUID()}` };
mkdirSync("test-screenshots", { recursive: true });
const shot = (p, n) => p.screenshot({ path: `test-screenshots/e2e-isf-${n}.png` });
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
const pdf = `${process.env.TEMP ?? "."}/isf-e2e-${run}.pdf`;
writeFileSync(pdf, `%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Count 0/Kids[]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF ${run}\n`);
let orgId, siteId, studyId, browser;
const userIds = [];

async function signIn(who) {
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 950 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });
  await page.goto(`${BASE}/site360/login`, { waitUntil: "networkidle", timeout: 120000 });
  await page.fill('input[type="email"]', who.email);
  await page.fill('input[type="password"]', who.password);
  await page.getByRole("button", { name: /sign in/i }).first().click();
  await page.waitForURL(/\/site360(\/)?$/, { timeout: 60000 }).catch(() => {});
  await page.goto(`${BASE}/site360/isf`, { waitUntil: "networkidle", timeout: 120000 });
  return { page, errors };
}

try {
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-isf-${run}`, type: "Site" }]).select("id").single(), "org").data.id;
  for (const [who, role, name] of [[coord, "Site Coordinator", "Casey Coord"], [pi, "Investigator", "Dr Pat Lee"]]) {
    who.id = must(await svc.auth.admin.createUser({ email: who.email, password: who.password, email_confirm: true }), "user").data.user.id;
    userIds.push(who.id);
    must(await svc.from("user_roles").insert([{ user_id: who.id, org_id: orgId, role, email: who.email, full_name: name, is_active: true }]), "role");
  }
  studyId = must(await svc.from("studies").insert([{ org_id: orgId, user_id: coord.id, study_id: studyCode, status: "Active", protocol: "ISF E2E", phase: "Phase II", sponsor: "E2E" }]).select("id").single(), "study").data.id;
  siteId = must(await svc.from("sites").insert([{ org_id: orgId, site_name: `E2E Site ${run}`, site_code: "101", pi_name: "Dr Pat Lee", status: "Active" }]).select("id").single(), "site").data.id;
  must(await svc.from("site_studies").insert([{ site_id: siteId, study_id: studyId, org_id: orgId, status: "Active" }]), "site study");
  must(await svc.from("study_members").insert([{ org_id: orgId, study_id: studyId, user_id: pi.id, email: pi.email, role: "Investigator", is_active: true }]), "pi member");

  browser = await chromium.launch({ channel: "chrome" });

  // --- Coordinator --------------------------------------------------------------------------------------------
  const c = await signIn(coord);
  const p = c.page;
  await p.getByRole("button", { name: "Start the ISF" }).waitFor({ timeout: 60000 });
  check(await p.getByText("400 placeholders (284 Core)").isVisible(), "start screen explains the 400 placeholders");
  await shot(p, "1-start");
  await p.getByRole("button", { name: "Start the ISF" }).click();
  await p.getByRole("navigation", { name: "Zones" }).waitFor({ timeout: 60000 });
  const zoneButtons = await p.getByRole("navigation", { name: "Zones" }).getByRole("button").count();
  check(zoneButtons === 14, `14 zones shown (${zoneButtons})`);

  await p.getByRole("navigation", { name: "Zones" }).getByRole("button", { name: /05 IRB or IEC/ }).click();
  await p.getByRole("button", { name: "ISF_05.02.01-02 Ethics Approval" }).click();
  await p.getByRole("button", { name: "File a record" }).click();
  await p.getByLabel("File", { exact: true }).setInputFiles(pdf);
  await p.locator('div[role="dialog"] input').nth(1).fill(`IRB approval ${run}`);
  await shot(p, "2-file-dialog");
  await p.getByRole("button", { name: "File record", exact: true }).click();
  await p.getByText("Filed to ISF_05.02.01-02 Ethics Approval as Draft, version 1.").waitFor({ timeout: 60000 });
  const rec = must(await svc.from("isf_documents").select("id, status, version_no, file_hash, filed_name, subartifact_code, uploaded_by").eq("site_id", siteId).single(), "record").data;
  check(rec.status === "Draft" && rec.version_no === 1 && /^[0-9a-f]{64}$/.test(rec.file_hash) && rec.uploaded_by === coord.id, `record filed as Draft v1 with server hash (${rec.filed_name})`);
  check(/_101_ISF_05\.02\.01_EthicsApproval_v1_\d{4}-\d{2}-\d{2}\.pdf$/.test(rec.filed_name), "file named in the ISF RM format");

  await p.getByRole("button", { name: new RegExp(`IRB approval ${run}`) }).first().click();
  await p.getByRole("button", { name: "Send for review" }).first().click();
  await p.locator('div[role="dialog"][aria-label="Send for review"]').getByRole("button", { name: "Send for review" }).click();
  await p.getByText("Sent for review.").waitFor({ timeout: 30000 });
  const approveBtn = p.getByRole("button", { name: "Approve", exact: true });
  check(await approveBtn.isDisabled(), "uploader can't approve their own version");
  await shot(p, "3-record");
  await p.getByRole("button", { name: "Close", exact: true }).click();

  await p.getByRole("navigation", { name: "Zones" }).getByRole("button", { name: /07 Site Documentation/ }).click();
  await p.getByRole("button", { name: "ISF_07.03.08-01 Investigators Agreement (Device)" }).click();
  await p.getByRole("button", { name: "Propose N/A…" }).click();
  const dlg = p.locator('div[role="dialog"][aria-label="Propose Not Applicable"]');
  await dlg.locator("select").selectOption("artifact");
  await dlg.locator("textarea").fill("Drug-only study; no device is used at this site");
  check(await dlg.getByText("What happens next").isVisible(), "'What happens next' shown for Not Applicable");
  await dlg.getByRole("button", { name: "Propose" }).click();
  await p.getByText("Proposed as Not Applicable").waitFor({ timeout: 30000 });
  const proposed = must(await svc.from("isf_index_items").select("applicability, na_proposed_by").eq("site_id", siteId).eq("artifact_code", "ISF_07.03.08"), "items").data;
  check(proposed.length === 2 && proposed.every((i) => i.applicability === "Applicable" && i.na_proposed_by === coord.id), "both device subartifacts proposed, still Applicable");
  check(c.errors.length === 0, `coordinator: no page errors or browser dialogs ${JSON.stringify(c.errors)}`);

  // --- PI -----------------------------------------------------------------------------------------------------
  const q = await signIn(pi);
  const pp = q.page;
  await pp.getByRole("button", { name: /Reviews/ }).click();
  await pp.getByText(`IRB approval ${run}`).click();
  await pp.getByRole("button", { name: "Approve", exact: true }).click();
  await pp.locator('div[role="dialog"][aria-label="Approve record"]').getByRole("button", { name: "Approve" }).click();
  await pp.getByText("Approved.").waitFor({ timeout: 30000 });
  await pp.getByRole("button", { name: "Close", exact: true }).click();
  const approved = must(await svc.from("isf_documents").select("status, approved_by").eq("id", rec.id).single(), "approved").data;
  check(approved.status === "Approved" && approved.approved_by === pi.id, "PI approved the record");

  await pp.getByRole("button", { name: /Reviews/ }).click();
  await pp.getByText("ISF_07.03.08-01 Investigators Agreement (Device)").click();
  await pp.getByRole("button", { name: "Approve / reject N/A" }).click();
  const d2 = pp.locator('div[role="dialog"][aria-label="Decide Not Applicable"]');
  await d2.locator('input[type="password"]').fill("wrong password");
  await d2.getByRole("button", { name: "Approve (sign)" }).click();
  await d2.getByText("That password is not correct").waitFor({ timeout: 30000 });
  check(true, "wrong password is refused in the dialog");
  await d2.locator('input[type="password"]').fill(pi.password);
  await shot(pp, "4-decide-na");
  await d2.getByRole("button", { name: "Approve (sign)" }).click();
  await pp.getByText("Approved as Not Applicable (signed).").waitFor({ timeout: 30000 });
  const item = must(await svc.from("isf_index_items").select("applicability, na_approved_by, na_signature_id").eq("site_id", siteId).eq("subartifact_code", "ISF_07.03.08-01").single(), "na").data;
  check(item.applicability === "Not Applicable" && item.na_approved_by === pi.id && !!item.na_signature_id, "PI's signed approval makes it Not Applicable");
  await shot(pp, "5-index-na");
  check(q.errors.length === 0, `PI: no page errors or browser dialogs ${JSON.stringify(q.errors)}`);
} catch (e) {
  failures.push(e.message.split("\n")[0]);
  console.log(`FAIL ${e.message}`);
  for (const ctx of browser?.contexts() ?? []) for (const pg of ctx.pages()) await pg.screenshot({ path: `test-screenshots/e2e-isf-error-${Math.random().toString(36).slice(2, 6)}.png` }).catch(() => {});
} finally {
  if (browser) await browser.close().catch(() => {});
  for (const id of userIds) await svc.from("user_roles").update({ is_active: false }).eq("user_id", id);
  const { data } = await svc.from("isf_upload_receipts").select("path").eq("site_id", siteId ?? "00000000-0000-0000-0000-000000000000");
  if (data?.length) await svc.storage.from("isf-documents").remove(data.map((r) => r.path));
  console.log("cleaned up");
  if (failures.length) { console.log(`\n${failures.length} FAILED`); process.exitCode = 1; } else console.log("\nALL PASSED");
}
