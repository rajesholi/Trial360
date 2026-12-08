// End-to-end portal sign-in (migration 20261201000001): real browser, DEV Supabase only. A participant signs in to
// Participant360 and sees their portal; an invited Site Coordinator (not the organisation's creator) signs in to Site360.
// Usage: start `next dev -p 3100` with .env.dev loaded (SUPABASE_SERVICE_ROLE_KEY=$DEV_SUPABASE_SERVICE_ROLE_KEY), then: node tests/e2e/portal-sign-in.mjs
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";
process.loadEnvFile(".env.dev");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!url.includes("ikjusswwskrkjwxovgza")) throw new Error("not dev");
const svc = createClient(url, process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const run = randomUUID().slice(0, 8);
const base = "http://localhost:3100";
const shot = (n) => `test-screenshots/e2e-portal-${n}.png`;
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
const password = `Pw-${randomUUID()}`;
const patientEmail = `e2e-${run}-patient@example.test`;
const coordEmail = `e2e-${run}-coord@example.test`;
const userIds = [];
let orgId, studyId, siteId, participantId, browser;

async function signIn(page, path, email, button = "Sign in") {
  await page.goto(`${base}${path}`, { waitUntil: "networkidle", timeout: 120000 });
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(password);
  await page.getByRole("button", { name: button, exact: true }).click();
}

try {
  const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data; };
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-${run}-site`, type: "Site" }]).select("id").single(), "org").id;
  studyId = must(await svc.from("studies").insert([{ org_id: orgId, study_id: `E2E-${run}`, status: "Startup" }]).select("id").single(), "study").id;
  for (const email of [patientEmail, coordEmail]) {
    userIds.push(must(await svc.auth.admin.createUser({ email, password, email_confirm: true }), "user").user.id);
  }
  must(await svc.from("user_roles").insert([{ user_id: userIds[1], org_id: orgId, role: "Site Coordinator", email: coordEmail, is_active: true }]), "role");
  siteId = must(await svc.from("sites").insert([{ org_id: orgId, site_name: `E2E Site ${run}`, site_code: "E2E", status: "active" }]).select("id").single(), "site").id;
  participantId = must(await svc.from("participants").insert([{ org_id: orgId, study_id: studyId, participant_code: `E2E-${run}`,
    email: patientEmail, full_name: "Pat Participant", status: "enrolled" }]).select("id").single(), "participant").id;

  browser = await chromium.launch({ channel: "chrome" });

  // Participant360
  const p = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await signIn(p, "/participant360/login", patientEmail);
  await p.waitForURL(/\/participant360\/?$/, { timeout: 60000 }).catch(() => {});
  await p.getByText("Loading your portal").waitFor({ state: "hidden", timeout: 60000 }).catch(() => {});
  check(await p.getByText("Pat").first().isVisible().catch(() => false), "portal shows the participant's name");
  check(/\/participant360\/?$/.test(new URL(p.url()).pathname), "participant lands on the portal");
  check(!(await p.getByText("No participant account found").isVisible().catch(() => false)), "no 'No participant account found' error");
  await p.screenshot({ path: shot("participant") });

  // Site360
  const s = await (await browser.newContext()).newPage();
  await signIn(s, "/site360/login", coordEmail, "Sign in to Site360");
  await s.waitForURL(/\/site360\/?$/, { timeout: 60000 }).catch(() => {});
  await s.getByText("Loading Site360").waitFor({ state: "hidden", timeout: 60000 }).catch(() => {});
  check(await s.getByText(`E2E Site ${run}`).first().isVisible({ timeout: 30000 }).catch(() => false), "Site360 dashboard shows the member's site");
  check(/\/site360\/?$/.test(new URL(s.url()).pathname), "invited site coordinator lands on Site360");
  check(!(await s.getByText("isn't set up for Site360").isVisible().catch(() => false)), "no 'isn't set up for Site360' error");
  await s.screenshot({ path: shot("site360") });
} catch (e) {
  check(false, `run: ${e.message}`);
} finally {
  await browser?.close();
  if (participantId) await svc.from("participants").delete().eq("id", participantId);
  await svc.from("user_roles").delete().in("user_id", userIds);
  if (siteId) await svc.from("sites").delete().eq("id", siteId);
  if (studyId) await svc.from("studies").delete().eq("id", studyId);
  for (const id of userIds) await svc.auth.admin.deleteUser(id);
  if (orgId) await svc.from("organizations").delete().eq("id", orgId);
}
console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL PASS");
process.exit(failures.length ? 1 : 0);
