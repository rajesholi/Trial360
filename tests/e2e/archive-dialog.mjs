// End-to-end Fix 7: archiving a TMF360 document asks for the reason on the page (no browser prompt), and the
// database stamps the time. Real browser, DEV Supabase only.
// Usage: start `next dev -p 3100` with .env.dev loaded, then: node tests/e2e/archive-dialog.mjs
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";
import { openPanel } from "./lib/nav.mjs";
process.loadEnvFile(".env.dev");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!url.includes("ikjusswwskrkjwxovgza")) throw new Error("not dev");
const svc = createClient(url, process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const run = randomUUID().slice(0, 8);
const studyCode = `E2AD-${run}`;
const email = `e2e-${run}@example.test`, password = `Pw-${randomUUID()}`;
const shot = (n) => `test-screenshots/e2e-archive-dialog-${n}.png`;
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
let orgId, userId, browser, page;
const docName = `Old SOP ${run}`;

try {
  const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-${run}`, type: "Sponsor" }]).select("id").single(), "org").data.id;
  userId = must(await svc.auth.admin.createUser({ email, password, email_confirm: true }), "user").data.user.id;
  must(await svc.from("user_roles").insert([{ user_id: userId, org_id: orgId, role: "TMF Lead", email, full_name: "Arch Ivist", is_active: true }]), "role");
  must(await svc.from("studies").insert([{ org_id: orgId, user_id: userId, study_id: studyCode, status: "Active", protocol: "E2E", phase: "Phase II", sponsor: "E2E" }]), "study");
  const docId = must(await svc.from("documents").insert([{ org_id: orgId, user_id: userId, study_id: studyCode, status: "Draft", artifact_num: "01.01.01",
    artifact_name: "Trial Master File Plan", custom_file_name: docName, zone: "1" }]).select("id").single(), "doc").data.id;

  browser = await chromium.launch({ channel: "chrome" });
  page = await (await browser.newContext({ viewport: { width: 1500, height: 1000 } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });
  await page.goto("http://localhost:3100/platform", { waitUntil: "networkidle", timeout: 120000 });
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', password);
  await page.getByRole("button", { name: "Log in" }).click();
  await openPanel(page, "Documents");
  await page.getByText(docName).first().waitFor({ timeout: 60000 });

  const row = page.locator("tr", { hasText: docName }).first();
  await row.getByRole("button", { name: "Archive", exact: true }).click();
  await page.getByRole("heading", { name: "Archive document" }).waitFor({ timeout: 10000 });
  const archiveBtn = page.locator("div", { has: page.getByRole("heading", { name: "Archive document" }), hasText: "What happens next" }).last().getByRole("button", { name: "Archive", exact: true });
  check(await archiveBtn.isDisabled(), "Archive waits for a reason");
  check(await page.getByText("What happens next: the document moves to the archive").isVisible(), "'What happens next' shown");
  await page.getByLabel("Reason for archiving (required)").fill("Superseded by SOP v2");
  await page.screenshot({ path: shot("1-dialog") });
  await archiveBtn.click();
  await page.getByRole("heading", { name: "Archive document" }).waitFor({ state: "detached", timeout: 30000 });

  const doc = must(await svc.from("documents").select("status, archived_at, archive_reason, archived_by").eq("id", docId).single(), "read").data;
  check(doc.status === "Archived" && doc.archive_reason === "Superseded by SOP v2", "document archived with the reason");
  check(Math.abs(Date.now() - new Date(doc.archived_at).getTime()) < 120000 && doc.archived_by === email, `database time and archiver stamped ${JSON.stringify(doc)}`);
  const { data: audit } = await svc.from("audit_trail").select("action").eq("document_id", docId).eq("action", "Document archived");
  check((audit ?? []).length === 1, "audit entry written");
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
