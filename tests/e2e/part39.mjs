// End-to-end readiness checklists (Part 39, HLT-07): real browser, DEV Supabase only. A TMF Lead adds the standard
// checklists, starts a site inspection check, answers every item (a "No" needs a note) and completes it read-only.
// Usage: start `next dev -p 3100` with .env.dev loaded (SUPABASE_SERVICE_ROLE_KEY=$DEV_SUPABASE_SERVICE_ROLE_KEY), then: node tests/e2e/part39.mjs
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";
process.loadEnvFile(".env.dev");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!url.includes("ikjusswwskrkjwxovgza")) throw new Error("not dev");
const svc = createClient(url, process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const run = randomUUID().slice(0, 8);
const base = "http://localhost:3100";
const shot = (n) => `test-screenshots/e2e-part39-${n}.png`;
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
const email = `e2e-${run}-lead@example.test`;
const password = `Pw-${randomUUID()}`;
let orgId, userId, studyId, browser;
const code = `E2E-${run}`;

try {
  const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data; };
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-${run}-sponsor`, type: "Sponsor" }]).select("id").single(), "org").id;
  userId = must(await svc.auth.admin.createUser({ email, password, email_confirm: true }), "user").user.id;
  must(await svc.from("user_roles").insert([{ user_id: userId, org_id: orgId, role: "TMF Lead", email, is_active: true }]), "role");
  studyId = must(await svc.from("studies").insert([{ org_id: orgId, user_id: userId, study_id: code, status: "Startup" }]).select("id").single(), "study").id;
  must(await svc.from("study_members").insert([{ org_id: orgId, study_id: code, user_id: userId, email, role: "TMF Lead", is_active: true }]), "member");

  browser = await chromium.launch({ channel: "chrome" });
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${base}/platform`, { waitUntil: "networkidle", timeout: 180000 });
  await page.waitForSelector('input[type="password"]', { timeout: 180000 });
  await page.fill('input[type="email"], input[placeholder*="organisation"]', email);
  await page.fill('input[type="password"]', password);
  await page.getByRole("button", { name: /log in/i }).click();
  await page.waitForTimeout(6000);

  // Auditor score on the Dashboard comes only from a completed check.
  await page.goto(`${base}/platform/studies/${studyId}/dashboard`, { waitUntil: "networkidle", timeout: 180000 });
  await page.getByText("Auditor score").waitFor({ timeout: 90000 });
  check(await page.getByText("No audit completed").isVisible(), "Dashboard: no auditor score before any check is completed");

  await page.goto(`${base}/platform/studies/${studyId}/checklists`, { waitUntil: "networkidle", timeout: 180000 });
  await page.getByRole("heading", { name: new RegExp(`Readiness checklists · ${code}`) }).waitFor({ timeout: 90000 });
  check(await page.getByRole("tab", { name: "Readiness checklists" }).isVisible(), "Checklists tab sits next to Health & readiness");
  check(await page.getByText("No readiness checks yet.").isVisible(), "empty state shows");

  await page.getByLabel("Reason for adding the standard checklists").fill("Set up readiness checks");
  await page.getByRole("button", { name: "Add the standard checklists" }).click();
  await page.getByText("Added 4 standard checklists.").waitFor({ timeout: 30000 });
  check(true, "standard checklists added");

  await page.getByRole("button", { name: /Start a check/ }).click();
  const option = await page.getByLabel("Checklist", { exact: true }).locator("option", { hasText: "Site inspection" }).getAttribute("value");
  await page.getByLabel("Checklist", { exact: true }).selectOption(option);
  await page.getByLabel("Check title").fill("Site 101 inspection");
  await page.getByRole("button", { name: "Start check" }).click();
  await page.getByRole("heading", { name: "Site 101 inspection" }).waitFor({ timeout: 30000 });
  check(await page.getByText("0 of 8 answered").isVisible(), "check opens with 8 items, none answered");

  const yes = page.getByRole("button", { name: /^Yes: / });
  const n = await yes.count();
  await page.getByRole("button", { name: /^No: / }).first().click();
  check(await page.getByText("Say what is missing for every").isVisible(), "a No without a note blocks saving");
  await page.getByLabel(/^Note: /).first().fill("SIV report not yet filed");
  for (let i = 1; i < n; i++) await yes.nth(i).click();
  await page.getByRole("button", { name: /Save answers/ }).click();
  await page.getByText(`Saved ${n} answers.`).waitFor({ timeout: 30000 });
  check(await page.getByText(`${n} of ${n} answered`).isVisible(), "all answers saved");
  await page.screenshot({ path: shot("answers") });

  await page.getByLabel("Reason for completing").fill("Pre-inspection review with the site");
  await page.getByRole("button", { name: "Complete check" }).click();
  await page.getByText("Check completed. It is now read-only.").waitFor({ timeout: 30000 });
  check(await yes.first().isDisabled(), "completed check is read-only");

  await page.getByRole("button", { name: /All checks/ }).click();
  await page.getByText(`${n - 1} yes · 1 no · 0 N/A`).waitFor({ timeout: 30000 });
  check(await page.getByText("Completed", { exact: true }).isVisible(), "list shows the check as completed with its result");
  await page.screenshot({ path: shot("list") });

  // One No out of n answers: the Dashboard shows Yes ÷ (Yes + No) from this check.
  await page.goto(`${base}/platform/studies/${studyId}/dashboard`, { waitUntil: "networkidle", timeout: 180000 });
  const score = `${Math.round(((n - 1) / n) * 100)}%`;
  await page.getByText(score, { exact: true }).waitFor({ timeout: 30000 });
  check(await page.getByText(/^Site 101 inspection · /).isVisible(), `Dashboard: auditor score ${score} from "Site 101 inspection"`);
  check(!(await page.getByText("No audit completed").isVisible()), "Dashboard: 'No audit completed' is gone");
  await page.screenshot({ path: shot("dashboard") });
  check(errors.length === 0, `no page errors${errors.length ? ": " + errors.join(" | ") : ""}`);
} catch (e) {
  check(false, `run: ${e.message.split("\n")[0]}`);
} finally {
  await browser?.close();
  if (orgId) {
    for (const t of ["readiness_check_answers", "readiness_checks", "readiness_checklist_items", "readiness_checklists", "study_members", "user_roles"]) {
      await svc.from(t).delete().eq("org_id", orgId);
    }
    if (studyId) await svc.from("studies").delete().eq("id", studyId);
  }
  if (userId) await svc.auth.admin.deleteUser(userId);
  if (orgId) await svc.from("organizations").delete().eq("id", orgId);
}
console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL PASS");
process.exit(failures.length ? 1 : 0);
