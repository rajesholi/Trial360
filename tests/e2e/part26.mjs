// End-to-end Part 26: organisation document types (RM-07) in TMF Configuration and Document Intake, ingestion API keys
// (MIG-10) shown once and revoked, and a Collaboration task (WFL-02) completed from Study Tasks. DEV only.
// Usage: start `next dev -p 3100` with .env.dev loaded, then: node tests/e2e/part26.mjs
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
const studyCode = `E26-${run}`;
const email = `e2e-${run}@example.test`, password = `Pw-${randomUUID()}`;
const shot = (n) => `test-screenshots/e2e-part26-${n}.png`;
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
let orgId, userId, browser, page;

try {
  const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-${run}`, type: "Sponsor", code: "ACME" }]).select("id").single(), "org").data.id;
  userId = must(await svc.auth.admin.createUser({ email, password, email_confirm: true }), "user").data.user.id;
  must(await svc.from("user_roles").insert([{ user_id: userId, org_id: orgId, role: "System Administrator", email, full_name: "Cora Collab", is_active: true }]), "role");
  must(await svc.from("studies").insert([{ org_id: orgId, user_id: userId, study_id: studyCode, status: "Active", protocol: "E2E", phase: "Phase II", sponsor: "E2E" }]), "study");
  const userDb = createClient(url, anon, { auth: { persistSession: false } });
  await userDb.auth.signInWithPassword({ email, password });
  must(await userDb.rpc("seed_study_tmf_config", { p_study_code: studyCode }), "seed");
  const art = must(await svc.from("tmf_config").select("artifact_num, artifact_name").eq("study_id", studyCode).eq("type", "artifact").eq("is_enabled", true).order("artifact_num").limit(1).single(), "artifact").data;
  must(await svc.from("ai_settings").insert([{ org_id: orgId, feature: "classification", enabled: false, change_reason: "e2e: no paid model calls" }]), "ai off");
  must(await userDb.rpc("set_file_plan", { p_artifact: art.artifact_num, p_steps: [{ step_type: "collaboration", assignee_role: null, duration_days: 3 }, { step_type: "inbound_qc", assignee_role: null, duration_days: 5 }], p_reason: "Site input before QC" }), "file plan");
  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  pdfDoc.addPage([600, 800]).drawText(`Interim visit ${run}`, { x: 40, y: 740, size: 14, font });
  const pdf = Buffer.from(await pdfDoc.save());
  const typeName = `Interim Monitoring Report ${run}`;

  browser = await chromium.launch({ channel: "chrome" });
  page = await (await browser.newContext({ viewport: { width: 1500, height: 1000 } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });
  await page.goto("http://localhost:3100/platform", { waitUntil: "networkidle", timeout: 120000 });
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', password);
  await page.getByRole("button", { name: "Log in" }).click();

  // RM-07: add an organisation document type.
  await openPanel(page, "TMF Configuration");
  await page.getByRole("button", { name: /Organisation document types/ }).click();
  await page.getByRole("button", { name: /Add document type/ }).click();
  await page.getByLabel("Document type name").fill(typeName);
  await page.getByLabel("Mapped record type").selectOption(art.artifact_num);
  await page.getByLabel("Reason for adding the document type").fill("Our SOP naming");
  await page.getByRole("button", { name: "Add document type", exact: true }).click();
  await page.getByText(`Document type "${typeName}" added.`).waitFor({ timeout: 30000 });
  check(true, "organisation document type added");

  // MIG-10: create a key (shown once), then revoke it.
  await page.getByRole("button", { name: /Ingestion API keys/ }).click();
  await page.getByRole("button", { name: /Create API key/ }).click();
  await page.getByLabel("API key name").fill("CTMS test");
  await page.getByLabel("Reason for creating the key").fill("Integration test");
  await page.getByRole("button", { name: "Create key" }).click();
  await page.getByLabel("New API key").waitFor({ timeout: 30000 });
  check(/^t360_[A-Za-z0-9]{40}$/.test(await page.getByLabel("New API key").inputValue()), "the new key is shown once");
  await page.getByRole("button", { name: "Done" }).click();
  check(await page.getByLabel("New API key").count() === 0, "the key is gone after Done");
  await page.getByRole("button", { name: "Revoke" }).first().click();
  await page.getByLabel("Reason for revoking the key").fill("Test finished");
  await page.getByRole("button", { name: "Revoke key" }).click();
  await page.getByText('Key "CTMS test" revoked.').waitFor({ timeout: 30000 });
  check(true, "the key is revoked");

  // RM-07 in Document Intake: the type sets the record type and leads the suggested title.
  await openPanel(page, "Document Intake");
  await page.getByText("Drop files here").waitFor({ timeout: 30000 });
  await page.setInputFiles('input[type="file"][multiple]', { name: `visit ${run}.pdf`, mimeType: "application/pdf", buffer: pdf });
  await page.getByText("Integrity verified").waitFor({ timeout: 60000 });
  await page.getByLabel("Organisation document type").selectOption({ label: `${typeName} → ${art.artifact_num}` });
  check(await page.locator("select").filter({ hasText: "Choose an artifact" }).first().inputValue() === art.artifact_num, "the type sets its record type");
  const suggested = `${typeName} - ${studyCode}`;
  await page.getByText(`Suggested: ${suggested}`).waitFor({ timeout: 10000 });
  await page.getByRole("button", { name: "Use", exact: true }).click();
  await page.getByRole("button", { name: "File to TMF" }).click();
  await page.getByText("was filed to the TMF as a Draft").waitFor({ timeout: 30000 });
  const { data: doc } = await svc.from("documents").select("id, org_document_type_id, custom_file_name").eq("org_id", orgId).single();
  check(!!doc?.org_document_type_id && doc.custom_file_name === suggested, "filed with the organisation type and its title");

  // WFL-02: submit; the Collaboration task is done from Study Tasks, then Inbound QC opens.
  must(await userDb.rpc("submit_for_qc", { p_document: doc.id }), "submit");
  await openPanel(page, "Study Tasks");
  await page.getByRole("cell", { name: "Collaboration" }).first().waitFor({ timeout: 30000 });
  await page.getByRole("row", { name: /Collaboration/ }).getByRole("button").last().click();
  await page.getByLabel("Collaboration comment").fill("Site comments added");
  await page.getByRole("button", { name: "Mark collaboration done" }).click();
  await page.getByText(/Collaboration on .* is done/).waitFor({ timeout: 30000 });
  const { data: open } = await svc.from("document_tasks").select("task_type").eq("document_id", doc.id).eq("status", "open").single();
  check(open?.task_type === "inbound_qc", "Inbound QC opens after the collaboration");
  await page.screenshot({ path: shot("tasks"), fullPage: true });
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
