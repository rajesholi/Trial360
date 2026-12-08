// End-to-end Part 23: training study banner (PLT-05), template upload in TMF Configuration and a title pattern (STG-06,
// IDX-06), Add from template in Document Intake with the suggested title, filing, then the document ID in the Navigator
// (IDX-05) and the derived-files section (DI-04). DEV only.
// Usage: start `next dev -p 3100` with .env.dev loaded, then: node tests/e2e/part23.mjs
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { chromium } from "playwright";
import { openPanel } from "./lib/nav.mjs";
process.loadEnvFile(".env.dev");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL, anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!url.includes("ikjusswwskrkjwxovgza")) throw new Error("not dev");
const svc = createClient(url, process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const run = randomUUID().slice(0, 8);
const studyCode = `E23-${run}`;
const email = `e2e-${run}@example.test`, password = `Pw-${randomUUID()}`;
const shot = (n) => `test-screenshots/e2e-part23-${n}.png`;
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
let orgId, userId, browser, page;

try {
  const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-${run}`, type: "Sponsor", code: "ACME" }]).select("id").single(), "org").data.id;
  userId = must(await svc.auth.admin.createUser({ email, password, email_confirm: true }), "user").data.user.id;
  must(await svc.from("user_roles").insert([{ user_id: userId, org_id: orgId, role: "TMF Lead", email, full_name: "Tara Templates", is_active: true }]), "role");
  must(await svc.from("studies").insert([{ org_id: orgId, user_id: userId, study_id: studyCode, status: "Active", protocol: "E2E", phase: "Phase II", sponsor: "E2E" }]), "study");
  const userDb = createClient(url, anon, { auth: { persistSession: false } });
  await userDb.auth.signInWithPassword({ email, password });
  must(await userDb.rpc("seed_study_tmf_config", { p_study_code: studyCode }), "seed");
  const art = must(await svc.from("tmf_config").select("artifact_num, artifact_name").eq("study_id", studyCode).eq("type", "artifact").eq("is_enabled", true).order("artifact_num").limit(1).single(), "artifact").data;
  must(await svc.from("ai_settings").insert([{ org_id: orgId, feature: "classification", enabled: false, change_reason: "e2e: no paid model calls" }]), "ai off");
  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  pdfDoc.addPage([600, 800]).drawText(`Site visit form ${run}`, { x: 40, y: 740, size: 14, font });
  const pdf = Buffer.from(await pdfDoc.save());

  browser = await chromium.launch({ channel: "chrome" });
  page = await (await browser.newContext({ viewport: { width: 1500, height: 1000 } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });
  await page.goto("http://localhost:3100/platform", { waitUntil: "networkidle", timeout: 120000 });
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', password);
  await page.getByRole("button", { name: "Log in" }).click();

  // PLT-05: the empty study becomes a training study; the banner says so.
  await openPanel(page, "Study lifecycle");
  await page.getByRole("button", { name: "Make training" }).click();
  await page.getByLabel("Reason for the environment change").fill("Onboarding practice study");
  await page.getByRole("button", { name: "Make training study" }).click();
  await page.getByText("Training study", { exact: true }).waitFor({ timeout: 15000 });
  await page.getByText(/for practice\. Records here are not part of the TMF/).waitFor({ timeout: 70000 });
  check(true, "training study shows the Training banner");

  // IDX-06 + STG-06 in TMF Configuration.
  await openPanel(page, "TMF Configuration");
  await page.getByRole("button", { name: /Required fields by document type/ }).click();
  await page.getByLabel("Artifact for field rules").selectOption(art.artifact_num);
  await page.getByLabel("Title pattern").fill("{artifact} - {study} - v{version}");
  await page.getByText(`Example: ${art.artifact_name} - T003 - v2.0`).waitFor({ timeout: 5000 });
  await page.getByPlaceholder("e.g. IRB reference needed for inspections").fill("Consistent titles");
  await page.getByRole("button", { name: "Save fields" }).click();
  await page.getByText(`Fields for ${art.artifact_num} saved.`).waitFor({ timeout: 30000 });
  check(true, "title pattern saved with a live example");

  await page.getByRole("button", { name: /Document templates/ }).click();
  await page.getByRole("button", { name: /Add template/ }).click();
  await page.getByLabel("Template document type").selectOption(art.artifact_num);
  await page.getByLabel("Template name").fill("Site visit form");
  await page.getByLabel("Template version").fill("2.0");
  await page.setInputFiles('input[aria-label="Template file"]', { name: "site-visit.pdf", mimeType: "application/pdf", buffer: pdf });
  await page.getByLabel("Reason for adding the template").fill("Approved form v2");
  await page.getByRole("button", { name: "Add template", exact: true }).click();
  await page.getByText('Template "Site visit form" added.').waitFor({ timeout: 30000 });
  await page.getByRole("cell", { name: "Site visit form", exact: true }).waitFor({ timeout: 15000 });
  check(true, "template listed in the Template Center");

  // Add from template in Document Intake.
  await openPanel(page, "Document Intake");
  await page.getByRole("button", { name: /Add from template/ }).click();
  await page.getByLabel("Template", { exact: true }).selectOption({ label: `Site visit form v2.0 · ${art.artifact_num} ${art.artifact_name}` });
  await page.getByRole("button", { name: "Add to intake" }).click();
  await page.getByText(/is in intake below/).waitFor({ timeout: 30000 });
  await page.getByText("Integrity verified").waitFor({ timeout: 30000 });
  check(await page.getByText(/From a template/).isVisible(), "intake item marked as from a template");
  const title = `${art.artifact_name} - ${studyCode} - v2.0`;
  check(await page.locator(`input[value="${title}"]`).count() === 1, "title prefilled from the pattern");
  await page.locator(`input[value="${title}"]`).fill("");
  await page.getByText(`Suggested: ${title}`).waitFor({ timeout: 5000 });
  await page.getByRole("button", { name: "Use", exact: true }).click();
  check(await page.locator(`input[value="${title}"]`).count() === 1, "Use puts the suggested title back");
  await page.getByRole("button", { name: "File to TMF" }).click();
  await page.getByText("was filed to the TMF as a Draft").waitFor({ timeout: 30000 });
  const { data: doc } = await svc.from("documents").select("id, document_number").eq("org_id", orgId).single();
  check(doc?.document_number === `ACME-${studyCode}-TMF-${art.artifact_num}-0001`, `document ID assigned (${doc?.document_number})`);

  // IDX-05 in the Navigator; DI-04 section in the detail.
  await openPanel(page, "TMF Navigator");
  await page.getByText(doc.document_number).first().waitFor({ timeout: 30000 });
  check(true, "Navigator ID column shows the document ID");
  await page.getByText(title).first().click();
  await page.getByText("Document ID").waitFor({ timeout: 30000 });
  await page.getByText("Derived files").waitFor({ timeout: 15000 });
  check(true, "detail shows the document ID and derived files");
  await page.screenshot({ path: shot("detail"), fullPage: true });
  check(errors.length === 0, `no page errors ${JSON.stringify(errors)}`);
} catch (e) {
  failures.push(e.message.split("\n")[0]);
  console.log(`FAIL ${e.message}`);
  if (page) await page.screenshot({ path: shot("error"), fullPage: true }).catch(() => {});
} finally {
  if (browser) await browser.close().catch(() => {});
  if (orgId) await svc.from("ai_settings").delete().eq("org_id", orgId);
  if (userId) await svc.from("user_roles").update({ is_active: false }).eq("user_id", userId);
  console.log("cleaned up");
  if (failures.length) { console.log(`\n${failures.length} FAILED`); process.exitCode = 1; } else console.log("\nALL PASSED");
}
