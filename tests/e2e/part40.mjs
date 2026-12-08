// End-to-end report builder (Part 40, RPT-05): real browser, DEV Supabase only. A TMF Lead builds a documents report
// with a filter, previews it, counts by status, exports Excel, saves it shared and removes it.
// Usage: start `next dev -p 3100` with .env.dev loaded (SUPABASE_SERVICE_ROLE_KEY=$DEV_SUPABASE_SERVICE_ROLE_KEY), then: node tests/e2e/part40.mjs
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";
process.loadEnvFile(".env.dev");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!url.includes("ikjusswwskrkjwxovgza")) throw new Error("not dev");
const svc = createClient(url, process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const run = randomUUID().slice(0, 8);
const base = "http://localhost:3100";
const shot = (n) => `test-screenshots/e2e-part40-${n}.png`;
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
const email = `e2e-${run}-lead@example.test`;
const password = `Pw-${randomUUID()}`;
const code = `E2E-${run}`;
let orgId, userId, studyId, browser;

try {
  const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data; };
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-${run}-sponsor`, type: "Sponsor" }]).select("id").single(), "org").id;
  userId = must(await svc.auth.admin.createUser({ email, password, email_confirm: true }), "user").user.id;
  must(await svc.from("user_roles").insert([{ user_id: userId, org_id: orgId, role: "TMF Lead", email, is_active: true }]), "role");
  studyId = must(await svc.from("studies").insert([{ org_id: orgId, user_id: userId, study_id: code, status: "Startup" }]).select("id").single(), "study").id;
  must(await svc.from("study_members").insert([{ org_id: orgId, study_id: code, user_id: userId, email, role: "TMF Lead", is_active: true }]), "member");
  must(await svc.from("documents").insert([
    { org_id: orgId, user_id: userId, study_id: code, artifact_num: "02.01.02", artifact_name: "Protocol", custom_file_name: `Protocol ${run}`, status: "Draft" },
    { org_id: orgId, user_id: userId, study_id: code, artifact_num: "05.02.07", artifact_name: "Curriculum Vitae", custom_file_name: `CV Smith ${run}`, status: "Draft" },
    { org_id: orgId, user_id: userId, study_id: code, artifact_num: "05.02.07", artifact_name: "Curriculum Vitae", custom_file_name: `CV Jones ${run}`, status: "Draft" },
  ]), "docs");

  browser = await chromium.launch({ channel: "chrome" });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${base}/platform`, { waitUntil: "networkidle", timeout: 180000 });
  await page.waitForSelector('input[type="password"]', { timeout: 180000 });
  await page.fill('input[type="email"], input[placeholder*="organisation"]', email);
  await page.fill('input[type="password"]', password);
  await page.getByRole("button", { name: /log in/i }).click();
  await page.waitForTimeout(6000);

  await page.goto(`${base}/platform/studies/${studyId}/reportbuilder`, { waitUntil: "networkidle", timeout: 180000 });
  await page.getByRole("heading", { name: new RegExp(`Report builder · ${code}`) }).waitFor({ timeout: 90000 });
  check(await page.getByRole("tab", { name: "Report builder" }).isVisible(), "Report builder tab in Reports & exports");

  await page.getByRole("button", { name: /Add filter/ }).click();
  await page.getByLabel("Filter 1 field").selectOption("title");
  await page.getByLabel("Filter 1 condition").selectOption("contains");
  await page.getByLabel("Filter 1 value").fill("cv");
  await page.getByLabel("Sort by").selectOption("title");
  await page.getByRole("button", { name: /Preview/ }).click();
  await page.getByText("2 rows").waitFor({ timeout: 60000 });
  const cells = await page.getByRole("table", { name: "Report preview" }).locator("tbody tr").allInnerTexts();
  check(cells.length === 2 && cells[0].includes(`CV Jones ${run}`) && cells[1].includes(`CV Smith ${run}`), "filtered and sorted preview");

  await page.getByLabel("Count by").selectOption("artifact_name");
  await page.getByRole("button", { name: /Preview/ }).click();
  await page.getByText(/counted by Artifact/).waitFor({ timeout: 60000 });
  check((await page.getByRole("table", { name: "Report preview" }).locator("tbody tr").first().innerText()).includes("Curriculum Vitae\t2"), "count by artifact");
  await page.screenshot({ path: shot("count") });

  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), page.getByRole("button", { name: /Export Excel/ }).click()]);
  check(download.suggestedFilename().endsWith(".xlsx"), `Excel downloaded (${download.suggestedFilename()})`);

  await page.getByRole("button", { name: /Save report/ }).click();
  await page.getByLabel("Report name").fill(`CVs by artifact ${run}`);
  await page.getByText("Share with the organisation").click();
  await page.getByLabel("Reason for saving the report").fill("Monthly CV review");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByText(`Report "CVs by artifact ${run}" saved.`).waitFor({ timeout: 30000 });
  check(await page.getByRole("button", { name: `Open report CVs by artifact ${run}` }).waitFor({ timeout: 30000 }).then(() => true, () => false), "saved report listed");

  await page.getByRole("button", { name: /New report/ }).click();
  await page.getByRole("button", { name: `Open report CVs by artifact ${run}` }).click();
  check(await page.getByLabel("Count by").inputValue() === "artifact_name", "opening a saved report restores its definition");

  await page.locator("button").filter({ hasText: /^\s*Remove\s*$/ }).click();
  await page.getByLabel("Reason for removing the report").fill("Test finished");
  await page.getByRole("button", { name: "Remove report" }).click();
  await page.getByText(`Report "CVs by artifact ${run}" removed.`).waitFor({ timeout: 30000 });
  check(await page.getByRole("button", { name: `Open report CVs by artifact ${run}` }).waitFor({ state: "hidden", timeout: 30000 }).then(() => true, () => false), "removed report leaves the list");
  check(errors.length === 0, `no page errors${errors.length ? ": " + errors.join(" | ") : ""}`);
} catch (e) {
  check(false, `run: ${e.message.split("\n")[0]}`);
} finally {
  await browser?.close();
  if (orgId) {
    for (const t of ["custom_reports", "documents", "study_members", "user_roles"]) await svc.from(t).delete().eq("org_id", orgId);
    if (studyId) await svc.from("studies").delete().eq("id", studyId);
  }
  if (userId) await svc.auth.admin.deleteUser(userId);
  if (orgId) await svc.from("organizations").delete().eq("id", orgId);
}
console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL PASS");
process.exit(failures.length ? 1 : 0);
