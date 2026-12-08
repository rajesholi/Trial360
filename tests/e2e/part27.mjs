// End-to-end Part 27: header task badge and notifications (PLT-03), New study with product and sponsor code (STU-01),
// display name and Export list (USR-01), Navigator column search / Links / density (NAV-05/06), designated certifiers
// (CCP-02) and a per-study health threshold (HLT-04). DEV only.
// Usage: start `next dev -p 3100` with .env.dev loaded, then: node tests/e2e/part27.mjs
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";
import { openPanel } from "./lib/nav.mjs";
process.loadEnvFile(".env.dev");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL, anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!url.includes("ikjusswwskrkjwxovgza")) throw new Error("not dev");
const svc = createClient(url, process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const run = randomUUID().slice(0, 8);
const studyCode = `E27-${run}`, newStudy = `E27N-${run}`;
const email = `e2e-${run}@example.test`, password = `Pw-${randomUUID()}`;
const shot = (n) => `test-screenshots/e2e-part27-${n}.png`;
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
let orgId, userId, browser, page;

try {
  const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-${run}`, type: "Sponsor", code: "ACME" }]).select("id").single(), "org").data.id;
  userId = must(await svc.auth.admin.createUser({ email, password, email_confirm: true }), "user").data.user.id;
  must(await svc.from("user_roles").insert([{ user_id: userId, org_id: orgId, role: "System Administrator", email, full_name: "Hana Header", is_active: true }]), "role");
  const studyId = must(await svc.from("studies").insert([{ org_id: orgId, user_id: userId, study_id: studyCode, status: "Active", protocol: "E2E", phase: "Phase II", sponsor: "E2E" }]).select("id").single(), "study").data.id;
  const userDb = createClient(url, anon, { auth: { persistSession: false } });
  await userDb.auth.signInWithPassword({ email, password });
  must(await userDb.rpc("seed_study_tmf_config", { p_study_code: studyCode }), "seed");
  must(await svc.from("user_notifications").insert([{ org_id: orgId, user_id: userId, kind: "export_ready", title: `Your TMF export is ready ${run}`, body: "12 files", panel: "reports" }]), "notice");

  browser = await chromium.launch({ channel: "chrome" });
  page = await (await browser.newContext({ viewport: { width: 1500, height: 1000 } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });
  await page.goto("http://localhost:3100/platform", { waitUntil: "networkidle", timeout: 120000 });
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', password);
  await page.getByRole("button", { name: "Log in" }).click();

  // PLT-03: task badge and notifications.
  await page.getByRole("button", { name: /^My tasks: 0 open/ }).waitFor({ timeout: 30000 });
  check(true, "header shows the task badge");
  await page.getByRole("button", { name: "Notifications: 1 unread" }).click();
  await page.getByRole("dialog", { name: "Notifications" }).getByText(`Your TMF export is ready ${run}`).click();
  await page.getByRole("button", { name: "Notifications: 0 unread" }).waitFor({ timeout: 15000 });
  check(true, "opening a notification marks it read and opens its panel");

  // NAV-05/06: column search, Links column, density.
  await openPanel(page, "TMF Navigator");
  await page.getByRole("button", { name: /Columns/ }).click();
  await page.getByLabel("Find a column").fill("link");
  await page.getByText("Links", { exact: true }).click();
  await page.getByRole("columnheader", { name: /Links/ }).waitFor({ timeout: 10000 });
  check(true, "the Links column can be found and shown");
  await page.getByRole("button", { name: /Comfortable/ }).click();
  check(await page.getByRole("button", { name: /Compact/ }).isVisible(), "density switches to compact");

  // HLT-04: a threshold for this study only.
  await openPanel(page, "TMF Health & Readiness");
  await page.getByRole("button", { name: "Thresholds" }).click();
  await page.getByRole("button", { name: "Change threshold Open findings" }).click();
  await page.getByLabel("Amber threshold").fill("40");
  await page.getByLabel("Red threshold").fill("80");
  await page.getByLabel("Reason for the threshold change").fill("Pilot study tolerance");
  await page.getByRole("button", { name: "Save threshold" }).click();
  await page.getByText(`Threshold saved for ${studyCode}.`).waitFor({ timeout: 15000 });
  const { data: th } = await svc.from("health_thresholds").select("study_id, amber").eq("org_id", orgId).eq("indicator", "open_findings").single();
  check(th?.study_id === studyId && Number(th?.amber) === 40, "the threshold is stored for this study");

  // CCP-02: a designated certifier.
  await openPanel(page, "Study lifecycle");
  await page.getByLabel("Add a designated certifier").selectOption({ label: "Hana Header (System Administrator)" });
  await page.getByLabel("Reason for the certification change").fill("QA lead certifies copies");
  await page.getByRole("button", { name: "Add certifier" }).click();
  await page.getByText("Certifier added.").waitFor({ timeout: 15000 });
  check(true, "a designated certifier is added");

  // USR-01: display name and Export list.
  await openPanel(page, "User management");
  await page.getByRole("button", { name: `Edit display name for ${email}` }).click();
  await page.getByLabel(`Display name for ${email}`, { exact: true }).fill("Hana");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByLabel(`Display name for ${email}`, { exact: true }).waitFor({ state: "detached", timeout: 15000 });
  const { data: dn } = await svc.from("user_roles").select("display_name").eq("user_id", userId).single();
  check(dn?.display_name === "Hana", "the display name is saved");
  const download = page.waitForEvent("download", { timeout: 15000 });
  await page.getByRole("button", { name: /Export list/ }).click();
  check((await download).suggestedFilename().startsWith("users-"), "the user list exports as CSV");

  // STU-01: product and sponsor code on a new study.
  await openPanel(page, "Dashboard");
  await openPanel(page, "Studies");
  await page.getByRole("button", { name: /New study/ }).first().click();
  await page.getByPlaceholder("e.g. OIL-BR-US-10").fill(newStudy);
  await page.getByPlaceholder("e.g. OIL-101 (investigational product)").fill("ACM-500");
  await page.getByPlaceholder("e.g. ACME").fill("ACME");
  await page.getByRole("button", { name: "Create study" }).click();
  await page.getByText(`Dashboard - ${newStudy}`).waitFor({ timeout: 30000 });
  const { data: st } = await svc.from("studies").select("product_name, sponsor_code").eq("org_id", orgId).eq("study_id", newStudy).single();
  check(st?.product_name === "ACM-500" && st?.sponsor_code === "ACME", "the study stores product and sponsor code");
  await page.screenshot({ path: shot("done"), fullPage: true });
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
