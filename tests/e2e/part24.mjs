// End-to-end Part 24: new indexing fields and the timeline step (IDX-04, IDX-07), preview beside the form (IDX-01),
// list view (STG-08), My activity (PLT-04) and idle sign-out with a fast-forwarded clock (PLT-06). DEV only.
// Usage: start `next dev -p 3100` with .env.dev loaded, then: node tests/e2e/part24.mjs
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
const studyCode = `E24-${run}`;
const email = `e2e-${run}@example.test`, password = `Pw-${randomUUID()}`;
const shot = (n) => `test-screenshots/e2e-part24-${n}.png`;
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
let orgId, userId, browser, page;

try {
  const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-${run}`, type: "Sponsor", code: "ACME" }]).select("id").single(), "org").data.id;
  userId = must(await svc.auth.admin.createUser({ email, password, email_confirm: true }), "user").data.user.id;
  must(await svc.from("user_roles").insert([{ user_id: userId, org_id: orgId, role: "System Administrator", email, full_name: "Ida Intake", is_active: true }]), "role");
  const studyId = must(await svc.from("studies").insert([{ org_id: orgId, user_id: userId, study_id: studyCode, status: "Active", protocol: "E2E", phase: "Phase II", sponsor: "E2E" }]).select("id").single(), "study").data.id;
  const userDb = createClient(url, anon, { auth: { persistSession: false } });
  await userDb.auth.signInWithPassword({ email, password });
  must(await userDb.rpc("seed_study_tmf_config", { p_study_code: studyCode }), "seed");
  const art = must(await svc.from("tmf_config").select("artifact_num, artifact_name").eq("study_id", studyCode).eq("type", "artifact").eq("is_enabled", true).order("artifact_num").limit(1).single(), "artifact").data;
  must(await svc.from("ai_settings").insert([{ org_id: orgId, feature: "classification", enabled: false, change_reason: "e2e: no paid model calls" }]), "ai off");
  const mt = must(await svc.from("milestone_types").select("code, label").limit(1).single(), "milestone type").data;
  must(await svc.from("milestones").insert([{ org_id: orgId, study_id: studyId, scope_type: "study", scope_id: studyId, milestone_type: mt.code, planned_date: "2026-12-01" }]), "milestone");
  must(await svc.from("export_jobs").insert([{ org_id: orgId, study_id: studyId, kind: "zip", status: "done", requested_by: userId, file_count: 4 }]), "export job");
  must(await svc.from("org_security_settings").insert([{ org_id: orgId, require_mfa: false, idle_timeout_minutes: 5, change_reason: "e2e" }]), "idle policy");
  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  pdfDoc.addPage([600, 800]).drawText(`Delegation log ${run}`, { x: 40, y: 740, size: 14, font });
  const pdf = Buffer.from(await pdfDoc.save());

  browser = await chromium.launch({ channel: "chrome" });
  const context = await browser.newContext({ viewport: { width: 1500, height: 1000 } });
  page = await context.newPage();
  await page.clock.install();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });
  await page.goto("http://localhost:3100/platform", { waitUntil: "networkidle", timeout: 120000 });
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', password);
  await page.getByRole("button", { name: "Log in" }).click();

  // IDX-04 / IDX-07 / IDX-01 in Document Intake.
  await openPanel(page, "Document Intake");
  await page.getByText("Drop files here").waitFor({ timeout: 30000 });
  await page.setInputFiles('input[type="file"][multiple]', { name: `Delegation ${run}.pdf`, mimeType: "application/pdf", buffer: pdf });
  await page.getByText("Integrity verified").waitFor({ timeout: 60000 });
  await page.getByRole("button", { name: / Preview$/ }).click();
  await page.locator(`iframe[title="Preview of Delegation ${run}.pdf"]`).waitFor({ timeout: 15000 });
  check(true, "preview shows beside the indexing form");
  await page.locator("select").filter({ hasText: "Choose an artifact" }).selectOption(art.artifact_num);
  await page.getByLabel("Author", { exact: true }).fill("Dr Ada Lee");
  await page.getByLabel("Receipt date", { exact: true }).fill("2026-10-01");
  await page.getByText("Received as a certified copy").click();
  await page.getByLabel("Comments", { exact: true }).fill("Signed by the PI on site.");
  check(await page.getByText("25 / 64,000").isVisible(), "comments show a character counter");
  await page.getByLabel("Expiry date", { exact: true }).fill("2028-01-31");
  await page.getByLabel("Study milestone", { exact: true }).selectOption({ label: `${mt.label} (planned 2026-12-01)` });

  // STG-08 list view shows the draft values.
  await page.getByRole("button", { name: /List/ }).click();
  await page.getByRole("cell", { name: "Ready to file" }).waitFor({ timeout: 5000 });
  check(true, "list view shows the item as ready to file");
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await page.getByRole("button", { name: "File to TMF" }).click();
  await page.getByText("was filed to the TMF as a Draft").waitFor({ timeout: 30000 });
  const { data: doc } = await svc.from("documents").select("author, received_date, received_as_certified_copy, expiry_date, milestone_id, comments").eq("org_id", orgId).single();
  check(doc?.author === "Dr Ada Lee" && doc?.received_date === "2026-10-01" && doc?.received_as_certified_copy === true && doc?.expiry_date === "2028-01-31" && !!doc?.milestone_id && doc?.comments === "Signed by the PI on site.",
    `new fields filed onto the document ${JSON.stringify(doc)}`);

  // PLT-04 My activity.
  await openPanel(page, "My activity");
  await page.getByRole("cell", { name: /ZIP export/ }).waitFor({ timeout: 15000 });
  check(await page.getByRole("cell", { name: studyCode }).isVisible(), "My activity lists the export job with its study");
  await page.screenshot({ path: shot("activity"), fullPage: true });

  // PLT-06 idle sign-out: warned after 4 idle minutes, signed out after 5.
  await page.clock.fastForward("04:05");
  await page.getByRole("alertdialog", { name: "You are about to be signed out" }).waitFor({ timeout: 10000 });
  check(true, "warned a minute before the idle sign-out");
  await page.clock.fastForward("01:05");
  await page.getByText(/You were signed out after 5 minutes without activity/).waitFor({ timeout: 15000 });
  check(true, "signed out after 5 idle minutes with an explanation");
  check(errors.length === 0, `no page errors ${JSON.stringify(errors)}`);
} catch (e) {
  failures.push(e.message.split("\n")[0]);
  console.log(`FAIL ${e.message}`);
  if (page) await page.screenshot({ path: shot("error"), fullPage: true }).catch(() => {});
} finally {
  if (browser) await browser.close().catch(() => {});
  if (orgId) { await svc.from("ai_settings").delete().eq("org_id", orgId); await svc.from("export_jobs").delete().eq("org_id", orgId); }
  if (userId) await svc.from("user_roles").update({ is_active: false }).eq("user_id", userId);
  console.log("cleaned up");
  if (failures.length) { console.log(`\n${failures.length} FAILED`); process.exitCode = 1; } else console.log("\nALL PASSED");
}
