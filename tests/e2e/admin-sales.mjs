// "Talk to sales" → admin portal, in a real browser, DEV Supabase only.
// A visitor sends the form on /contact.html; a platform admin (two-factor) opens Admin → Sales Messages, sees it,
// marks it Contacted with a note. Usage: start `next dev -p 3100` with .env.dev loaded, then: node tests/e2e/admin-sales.mjs
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";
import { totp } from "./lib/totp.mjs";
process.loadEnvFile(".env.dev");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!url.includes("ikjusswwskrkjwxovgza")) throw new Error("not dev");
const svc = createClient(url, process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const base = "http://localhost:3100";
const run = randomUUID().slice(0, 8);
const shot = (n) => `test-screenshots/e2e-admin-sales-${n}.png`;
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
const password = `Admin-${run}-2026`;
const opEmail = `test-${run}-e2e-operator@example.test`;
const visitorEmail = `test-${run}-e2e-visitor@example.test`;
const subject = `E2E pricing ${run}`;
let opId, browser;

try {
  opId = (await svc.auth.admin.createUser({ email: opEmail, password, email_confirm: true })).data.user.id;
  await svc.from("admin_users").insert([{ email: opEmail, is_active: true }]);

  browser = await chromium.launch({ channel: "chrome" });
  const page = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });

  // 1. A visitor sends the Talk to sales form.
  await page.goto(`${base}/contact.html`, { waitUntil: "networkidle", timeout: 180000 });
  await page.fill("input[name=full_name]", "E2E Visitor");
  await page.fill("input[name=email]", visitorEmail);
  await page.fill("input[name=company]", "E2E CRO");
  await page.fill("input[name=subject]", subject);
  await page.fill("textarea[name=message]", "How is Trial360 OS priced for 12 studies?");
  await page.click("#sendBtn");
  await page.waitForSelector("#formStatus.ok, #formStatus.bad", { timeout: 60000 });
  check(await page.locator("#formStatus.ok").count() === 1, "visitor sees the thank-you message");

  // 2. The admin signs in (two-factor set-up on first sign-in) and opens Sales Messages.
  await page.goto(`${base}/admin`, { waitUntil: "networkidle", timeout: 180000 });
  await page.fill('input[type="email"]', opEmail);
  await page.fill('input[type="password"]', password);
  await page.getByRole("button", { name: /Sign in to Admin Portal/ }).click();
  await page.getByText("Set up two-factor sign-in").waitFor({ timeout: 60000 });
  const secret = (await page.getByTestId("mfa-secret").textContent({ timeout: 60000 })).trim();
  await page.fill('input[aria-label="Authenticator code"]', totp(secret));
  await page.getByRole("button", { name: "Turn on and continue" }).click();
  await page.getByRole("heading", { name: "Admin Dashboard" }).waitFor({ timeout: 60000 });
  await page.getByText("Loading client data…").waitFor({ state: "detached", timeout: 60000 });
  check(!(await page.getByText(/could not be loaded/).count()), "portal loads with no error banner");

  await page.getByRole("button", { name: /Sales Messages/ }).click();
  await page.getByRole("heading", { name: /Sales Messages \(/ }).waitFor({ timeout: 30000 });
  const row = page.locator("tr", { hasText: subject });
  await row.first().waitFor({ timeout: 30000 }).catch(() => {});
  check(await row.count() === 1, "the message is listed in Sales Messages");
  await page.screenshot({ path: shot("list") });

  // 3. Open it, mark Contacted with a note, save.
  await row.click();
  // The text shows twice: the preview in the row and the full message in the detail pane.
  await page.getByRole("link", { name: /Reply by email/ }).waitFor({ timeout: 30000 });
  check(await page.getByText("How is Trial360 OS priced for 12 studies?").count() === 2, "the full message opens in the detail pane");
  await page.getByRole("button", { name: "Contacted", exact: true }).click();
  check(await page.getByText("What happens next:").count() === 1, "'What happens next' shows before saving");
  await page.fill("#sales-notes", "Sent pricing by email");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByText("Last updated").waitFor({ timeout: 30000 });
  const { data } = await svc.from("sales_inquiries").select("status,notes,updated_by").eq("email", visitorEmail).single();
  check(data?.status === "Contacted" && data?.notes === "Sent pricing by email" && data?.updated_by === opId, "status and note saved, stamped with the admin");
  await page.screenshot({ path: shot("detail") });

  check(errors.length === 0, `no page errors (${errors.join(" | ")})`);
} catch (e) {
  failures.push(String(e));
  console.log("FAIL", e);
} finally {
  await browser?.close();
  await svc.from("sales_inquiries").delete().eq("email", visitorEmail);
  await svc.from("admin_users").delete().eq("email", opEmail);
  if (opId) await svc.auth.admin.deleteUser(opId);
}
console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL PASSED");
process.exit(failures.length ? 1 : 0);
