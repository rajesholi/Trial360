// End-to-end: the document viewer shows Archive, Delete and Query from the document list, their dialogs open above
// the viewer, and archiving closes it. The viewer fills the screen. Real browser, DEV Supabase only.
// Usage: start `next dev -p 3100` with .env.dev loaded, then: node tests/e2e/viewer-actions.mjs
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";
import { openPanel } from "./lib/nav.mjs";
process.loadEnvFile(".env.dev");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!url.includes("ikjusswwskrkjwxovgza")) throw new Error("not dev");
const svc = createClient(url, process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const run = randomUUID().slice(0, 8);
const studyCode = `E2VA-${run}`;
const email = `e2e-${run}@example.test`, password = `Pw-${randomUUID()}`;
const shot = (n) => `test-screenshots/e2e-viewer-actions-${n}.png`;
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
let orgId, userId, browser, page;
const docName = `Viewer SOP ${run}`;

try {
  const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-${run}`, type: "Sponsor" }]).select("id").single(), "org").data.id;
  userId = must(await svc.auth.admin.createUser({ email, password, email_confirm: true }), "user").data.user.id;
  must(await svc.from("user_roles").insert([{ user_id: userId, org_id: orgId, role: "TMF Lead", email, full_name: "Vera Viewer", is_active: true, can_delete: true }]), "role");
  must(await svc.from("studies").insert([{ org_id: orgId, user_id: userId, study_id: studyCode, status: "Active", protocol: "E2E", phase: "Phase II", sponsor: "E2E" }]), "study");
  const docId = must(await svc.from("documents").insert([{ org_id: orgId, user_id: userId, study_id: studyCode, status: "Draft", artifact_num: "01.01.01",
    artifact_name: "Trial Master File Plan", custom_file_name: docName, zone: "1" }]).select("id").single(), "doc").data.id;

  browser = await chromium.launch({ channel: "chrome" });
  page = await (await browser.newContext({ viewport: { width: 1600, height: 1000 } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });
  await page.goto("http://localhost:3100/platform", { waitUntil: "networkidle", timeout: 120000 });
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', password);
  await page.getByRole("button", { name: "Log in" }).click();
  await openPanel(page, "Documents");
  await page.getByText(docName).first().waitFor({ timeout: 60000 });

  const openViewer = async () => {
    await page.goto(`http://localhost:3100/platform?doc=${docId}`, { waitUntil: "networkidle", timeout: 120000 });
    await page.getByRole("button", { name: "Close viewer" }).waitFor({ timeout: 60000 });
  };
  await openViewer();
  const viewer = page.getByRole("dialog", { name: /^Viewer:/ });
  await viewer.getByRole("button", { name: "Query" }).waitFor({ timeout: 60000 });
  const box = await viewer.locator(":scope > div").first().boundingBox();
  check(box && box.width > 1500, `viewer fills the screen (width ${box?.width})`);
  check(await viewer.getByRole("button", { name: "Archive" }).isVisible(), "Archive shown in viewer");
  check(await viewer.getByRole("button", { name: "Delete" }).isVisible(), "Delete shown in viewer");
  check(await viewer.getByRole("button", { name: "Comment" }).count() === 0, "no Comment button (Notes covers it)");
  await page.screenshot({ path: shot("1-toolbar") });

  // Delete: dialog opens above the viewer; cancel leaves the viewer open.
  await viewer.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("heading", { name: "Delete Document" }).click({ timeout: 10000 });
  check(true, "Delete dialog opens above the viewer");
  await page.getByRole("heading", { name: "Delete Document" }).locator("xpath=../..").getByRole("button", { name: "×" }).click();
  await page.getByRole("heading", { name: "Delete Document" }).waitFor({ state: "detached", timeout: 10000 });
  check(await viewer.isVisible(), "viewer stays open after cancelling Delete");

  // Query: dialog opens above the viewer.
  await viewer.getByRole("button", { name: "Query" }).click();
  await page.getByText("Query type").first().click({ timeout: 10000 });
  check(true, "Query dialog opens above the viewer");
  await page.screenshot({ path: shot("2-query") });
  await page.keyboard.press("Escape");
  await openViewer();

  // Archive: reason required, then the viewer closes.
  await viewer.getByRole("button", { name: "Archive" }).click();
  await page.getByRole("heading", { name: "Archive document" }).waitFor({ timeout: 10000 });
  await page.getByLabel("Reason for archiving (required)").fill("Superseded");
  await page.screenshot({ path: shot("3-archive") });
  await page.locator("div", { has: page.getByRole("heading", { name: "Archive document" }), hasText: "What happens next" }).last().getByRole("button", { name: "Archive", exact: true }).click();
  await page.getByRole("heading", { name: "Archive document" }).waitFor({ state: "detached", timeout: 30000 });
  await viewer.waitFor({ state: "detached", timeout: 10000 });
  check(true, "viewer closes after archiving");
  const doc = must(await svc.from("documents").select("status, archive_reason").eq("id", docId).single(), "read").data;
  check(doc.status === "Archived" && doc.archive_reason === "Superseded", "document archived with the reason");
  check(errors.length === 0, `no page errors or browser dialogs ${JSON.stringify(errors)}`);
} catch (e) {
  failures.push(e.message.split("\n")[0]);
  console.log(`FAIL ${e.message}`);
  if (page) await page.screenshot({ path: shot("error") }).catch(() => {});
} finally {
  if (browser) await browser.close().catch(() => {});
  if (userId) await svc.from("user_roles").update({ is_active: false }).eq("user_id", userId);
  console.log("cleaned up");
  if (failures.length) { console.log(`\n${failures.length} FAILED`); process.exitCode = 1; } else console.log("\nALL PASSED");
}
