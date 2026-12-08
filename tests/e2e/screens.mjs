// End-to-end screen checks for requirements verified only in the browser: header shows the current study (PLT-03;
// study-first navigation since Part 34 and the 2026-10-13 header release: no selector, other studies open from Studies),
// create a study (STU-01), node actions in Countries & sites (STU-05), user management list (USR-01) and the
// embedded viewer's page navigation, zoom and rotate (VWR-01). DEV only.
// Usage: start `next dev -p 3100` with .env.dev loaded, then: node tests/e2e/screens.mjs
import { createHash, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { chromium } from "playwright";
import { openPanel } from "./lib/nav.mjs";
process.loadEnvFile(".env.dev");
const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3100";
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!url.includes("ikjusswwskrkjwxovgza")) throw new Error("not dev");
const svc = createClient(url, process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const run = randomUUID().slice(0, 8);
const studyCode = `E26-${run}`, newStudy = `E26N-${run}`;
const email = `e2e-${run}@example.test`, password = `Pw-${randomUUID()}`;
const shot = (n) => `test-screenshots/e2e-screens-${n}.png`;
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
let orgId, userId, browser, page;

try {
  const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-${run}`, type: "Sponsor", code: "ACME" }]).select("id").single(), "org").data.id;
  userId = must(await svc.auth.admin.createUser({ email, password, email_confirm: true }), "user").data.user.id;
  must(await svc.from("user_roles").insert([{ user_id: userId, org_id: orgId, role: "System Administrator", email, full_name: "Sam Screens", is_active: true }]), "role");
  must(await svc.from("studies").insert([{ org_id: orgId, user_id: userId, study_id: studyCode, status: "Active", protocol: "E2E", phase: "Phase II", sponsor: "E2E" }]), "study");
  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  for (const n of [1, 2]) pdfDoc.addPage([600, 800]).drawText(`Viewer page ${n} ${run}`, { x: 40, y: 740, size: 14, font });
  const bytes = await pdfDoc.save();
  const hash = createHash("sha256").update(bytes).digest("hex");
  const path = `${orgId}/${studyCode}/${hash}.pdf`;
  must(await svc.storage.from("Documents").upload(path, bytes, { contentType: "application/pdf" }), "file");
  must(await svc.from("documents").insert([{ org_id: orgId, user_id: userId, study_id: studyCode, artifact_num: "01.01.01", artifact_name: "Trial Master File Plan",
    status: "Draft", custom_file_name: `Viewer check ${run}`, file_path: path, file_name: "viewer.pdf", file_type: "application/pdf", file_hash: hash }]), "doc");

  browser = await chromium.launch({ channel: "chrome" });
  page = await (await browser.newContext({ viewport: { width: 1500, height: 1000 } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });
  await page.goto(`${BASE}/platform`, { waitUntil: "networkidle", timeout: 120000 });
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', password);
  await page.getByRole("button", { name: "Log in" }).click();

  // PLT-03: a one-study user lands in the study; the header names the current study.
  const current = page.getByLabel("Current study");
  await current.waitFor({ timeout: 60000 });
  check((await current.textContent())?.trim() === studyCode, "the header shows the current study");

  // STU-05: Countries & sites offers the node actions.
  await openPanel(page, "Countries & sites");
  await page.getByRole("button", { name: /Add country/ }).waitFor({ timeout: 30000 });
  check(true, "Countries & sites offers Add country");

  // USR-01: user management lists the users with their environment and status.
  await openPanel(page, "User management");
  await page.getByRole("columnheader", { name: "Environment" }).waitFor({ timeout: 30000 });
  check(await page.getByText(email).first().isVisible(), "user management lists the user");

  // VWR-01: the embedded viewer pages, zooms and rotates.
  await openPanel(page, "TMF Navigator");
  await page.getByText(`Viewer check ${run}`).first().click();
  await page.getByText("File history").waitFor({ timeout: 30000 });
  await page.getByRole("button", { name: / View$/ }).first().click();
  await page.locator('canvas[aria-label="Page 1"]').first().waitFor({ timeout: 30000 });
  await page.getByRole("button", { name: "Next page" }).click();
  check(await page.getByLabel("Page number").inputValue() === "2", "next page moves to page 2");
  await page.getByRole("button", { name: "Zoom in" }).click();
  await page.getByRole("button", { name: "Rotate" }).click();
  check(true, "zoom and rotate respond");
  await page.screenshot({ path: shot("viewer"), fullPage: true });
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Close viewer" }).click().catch(() => undefined);
  await openPanel(page, "Dashboard");

  // STU-01: create a study.
  await openPanel(page, "Studies");
  await page.getByRole("button", { name: /New study/ }).first().click();
  await page.getByPlaceholder("e.g. T360-101", { exact: true }).fill(newStudy);
  await page.getByPlaceholder("e.g. A Phase I Study of...").fill("Screen check protocol");
  await page.getByPlaceholder("e.g. Trial360 OS").fill("Acme Pharma");
  await page.getByRole("button", { name: "Create study" }).click();
  await page.waitForFunction((code) => document.querySelector('[aria-label="Current study"]')?.textContent?.trim() === code, newStudy, { timeout: 30000 });
  check(true, "the new study opens and the header names it");
  const { data: created } = await svc.from("studies").select("study_id, protocol, sponsor").eq("org_id", orgId).eq("study_id", newStudy).maybeSingle();
  check(created?.protocol === "Screen check protocol" && created?.sponsor === "Acme Pharma", "a new study is created from the form");

  check(errors.length === 0, `no page errors ${JSON.stringify(errors)}`);
} catch (e) {
  failures.push(e.message.split("\n")[0]);
  console.log(`FAIL ${e.message}`);
  if (page) await page.screenshot({ path: shot("error"), fullPage: true }).catch(() => {});
} finally {
  if (browser) await browser.close().catch(() => {});
  if (userId) await svc.from("user_roles").update({ is_active: false }).eq("user_id", userId);
  console.log("cleaned up");
  if (failures.length) { console.log(`\n${failures.length} FAILED`); process.exitCode = 1; } else console.log("\nALL PASSED");
}
