// End-to-end organisation setup (TMF360 /setup) and site setup (Site360 /site360/setup) after invite-only sign-up:
// real browser, DEV Supabase only.
// Usage: start `next dev -p 3100` with .env.dev loaded (SUPABASE_SERVICE_ROLE_KEY=$DEV_SUPABASE_SERVICE_ROLE_KEY), then: node tests/e2e/setup.mjs
import { randomBytes, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";
process.loadEnvFile(".env.dev");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!url.includes("ikjusswwskrkjwxovgza")) throw new Error("not dev");
const svc = createClient(url, process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const base = "http://localhost:3100";
const run = randomUUID().slice(0, 8);
const shot = (n) => `test-screenshots/e2e-setup-${n}.png`;
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
const password = `Setup-${run}-2026`;
const tmfTokens = [], siteTokens = [], emails = [];
let browser;

async function signUp(page, path, token, email) {
  await page.goto(`${base}${path}?token=${token}`, { waitUntil: "networkidle", timeout: 120000 });
  await page.getByRole("heading", { name: "Create your account" }).waitFor();
  await page.fill("#full_name", "Sam Setup");
  await page.fill("#password", password);
  await page.fill("#confirm", password);
  await page.getByRole("button", { name: /Create account/ }).click();
  emails.push(email);
}

try {
  browser = await chromium.launch({ channel: "chrome" });
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });

  // TMF360
  const tmfEmail = `e2e-setup-${run}@example.test`;
  const tmfToken = randomBytes(32).toString("hex");
  await svc.from("signup_tokens").insert([{ token: tmfToken, org_name: `E2E Setup ${run}`, email: tmfEmail, expires_at: new Date(Date.now() + 86_400_000).toISOString(), created_by: "e2e" }]);
  tmfTokens.push(tmfToken);
  await signUp(page, "/signup", tmfToken, tmfEmail);
  await page.waitForURL(/\/setup$/, { timeout: 60000 });
  await page.getByRole("heading", { name: "Your organisation" }).waitFor({ timeout: 60000 });
  check(await page.locator('header img[src="/favicon.ico"]').isVisible(), "favicon shown top left");
  check(await page.locator("#name").inputValue() === `E2E Setup ${run}`, "organisation name filled in from the sign-up link");
  check(await page.locator("#full_name").inputValue() === "Sam Setup", "your name filled in from sign-up");
  const cont = page.getByRole("button", { name: /Continue/ });
  check(await cont.isDisabled(), "Continue disabled until type and country are chosen");
  const font = await page.locator("h1").evaluate((el) => getComputedStyle(el).fontFamily);
  check(/Space Grotesk/.test(font), "heading uses Space Grotesk");
  await page.screenshot({ path: shot("tmf-step1"), fullPage: true });
  await page.getByText("Sponsor", { exact: true }).click();
  await page.selectOption("#country", "United States");
  check(await cont.isEnabled(), "Continue enabled once step 1 is valid");
  await page.waitForTimeout(400); // the button's background fades in over .15s
  const btnBg = await cont.evaluate((el) => getComputedStyle(el).backgroundColor);
  check(btnBg === "rgb(242, 106, 27)", "primary button uses trial360os orange");
  await cont.click();
  await page.getByRole("heading", { name: "Records retention" }).waitFor();
  await page.fill("#years", "0");
  check(await page.getByRole("button", { name: /Create organisation/ }).isDisabled(), "Create disabled with 0 years");
  await page.getByRole("button", { name: "25 years" }).click();
  check(await page.getByText("What happens next:").isVisible(), "'What happens next' line shown");
  check(await page.getByText("from study close-out").isVisible(), "review shows the retention");
  await page.screenshot({ path: shot("tmf-step2"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: shot("tmf-step2-phone"), fullPage: true });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  check(!overflow, "no sideways scrolling on a phone");
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.getByRole("button", { name: /Create organisation/ }).click();
  await page.waitForURL(/\/platform/, { timeout: 60000 });
  check(true, "sent to /platform after setup");
  await page.waitForTimeout(4000);
  await page.screenshot({ path: shot("tmf-platform") });
  const { data: users } = await svc.auth.admin.listUsers({ perPage: 1000 });
  const tmfUser = users.users.find((u) => u.email === tmfEmail);
  const { data: role } = await svc.from("user_roles").select("org_id, role").eq("user_id", tmfUser?.id).single();
  check(role?.role === "System Administrator", "account is System Administrator of the new organisation");
  const { data: pol } = await svc.from("retention_policies").select("years").eq("org_id", role?.org_id).is("study_id", null).single();
  check(pol?.years === 25, "default retention saved");
  await page.goto(`${base}/setup`, { waitUntil: "networkidle" });
  await page.waitForURL(/\/platform/, { timeout: 60000 });
  check(true, "returning to /setup after setup goes to /platform");

  // Site360
  await ctx.clearCookies();
  await page.evaluate(() => localStorage.clear());
  const siteEmail = `e2e-sitesetup-${run}@example.test`;
  const siteToken = randomBytes(32).toString("hex");
  await svc.from("site360_signup_tokens").insert([{ token: siteToken, email: siteEmail, site_name: `E2E Site ${run}`, created_by: "e2e" }]);
  siteTokens.push(siteToken);
  await signUp(page, "/site360/signup", siteToken, siteEmail);
  await page.waitForURL(/\/site360\/setup$/, { timeout: 60000 });
  await page.getByRole("heading", { name: "Your site" }).waitFor({ timeout: 60000 });
  check(await page.locator("#site_name").inputValue() === `E2E Site ${run}`, "site name filled in from the sign-up link");
  await page.selectOption("#country", "United States");
  await page.fill("#pi_name", "Dr. Pat Lee");
  await page.fill("#pi_email", "not-an-email");
  await page.locator("#pi_email").blur();
  check(await page.getByText("Enter a valid email, or leave it empty.").isVisible(), "bad PI email flagged inline");
  await page.fill("#pi_email", "pi@site.example");
  await page.screenshot({ path: shot("site-step1"), fullPage: true });
  await page.getByRole("button", { name: /Continue/ }).click();
  await page.getByRole("heading", { name: "First study" }).waitFor();
  check(await page.getByRole("button", { name: /Create site/ }).isDisabled(), "Create site disabled without a study ID");
  await page.fill("#study_code", `E2E-${run}`);
  await page.screenshot({ path: shot("site-step2"), fullPage: true });
  await page.getByRole("button", { name: /Create site/ }).click();
  await page.waitForURL(/\/site360(\/home)?$/, { timeout: 60000 });
  check(true, "sent to Site360 after setup");
  const { data: users2 } = await svc.auth.admin.listUsers({ perPage: 1000 });
  const siteUser = users2.users.find((u) => u.email === siteEmail);
  const { data: srole } = await svc.from("user_roles").select("org_id, role").eq("user_id", siteUser?.id).single();
  check(srole?.role === "Site Coordinator", "account is Site Coordinator");
  const { data: sites } = await svc.from("sites").select("id").eq("org_id", srole?.org_id);
  check(sites?.length === 1, "site created");

  check(errors.length === 0, `no page errors or dialogs${errors.length ? `: ${errors.join(" | ")}` : ""}`);
} catch (e) {
  failures.push(String(e));
  console.error(e);
} finally {
  await browser?.close();
  const { data: users } = await svc.auth.admin.listUsers({ perPage: 1000 });
  for (const u of users.users.filter((x) => emails.includes(x.email))) {
    const { data: r } = await svc.from("user_roles").select("org_id").eq("user_id", u.id).maybeSingle();
    if (r?.org_id) {
      for (const t of ["site_members", "site_studies", "sites", "retention_policies", "study_members"]) await svc.from(t).delete().eq("org_id", r.org_id);
      await svc.from("studies").delete().eq("org_id", r.org_id);
      await svc.from("user_roles").delete().eq("org_id", r.org_id);
      await svc.from("document_number_counters").delete().eq("org_id", r.org_id);
      await svc.from("organizations").delete().eq("id", r.org_id);
    }
    await svc.from("user_roles").delete().eq("user_id", u.id);
    await svc.auth.admin.deleteUser(u.id);
  }
  if (tmfTokens.length) await svc.from("signup_tokens").delete().in("token", tmfTokens);
  if (siteTokens.length) await svc.from("site360_signup_tokens").delete().in("token", siteTokens);
  console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL PASSED");
  process.exit(failures.length ? 1 : 0);
}
