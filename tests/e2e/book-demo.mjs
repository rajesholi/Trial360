// Part 43 E: the public "Book a demo" form in a real browser, DEV Supabase only. It posts to /api/v1/demo-requests,
// the request is saved as Pending, and the thank-you step shows. A filled honeypot stores nothing.
// Usage: start `next dev -p 3100` with .env.dev loaded, then: node tests/e2e/book-demo.mjs
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";
process.loadEnvFile(".env.dev");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!url.includes("ikjusswwskrkjwxovgza")) throw new Error("not dev");
const svc = createClient(url, process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const base = "http://localhost:3100";
const run = randomUUID().slice(0, 8);
const email = `test-${run}-book-demo@example.test`;
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
let browser;

async function fillAndSubmit(page, { name, honeypot }) {
  await page.goto(`${base}/book-demo`, { waitUntil: "networkidle", timeout: 180000 });
  await page.fill('input[placeholder="Jane Smith"]', name);
  await page.fill('input[placeholder="jane@company.com"]', email);
  await page.fill('input[placeholder="e.g. Trial360 OS"]', "E2E Org");
  if (honeypot) await page.locator('input[name="website"]').fill(honeypot, { force: true });
  await page.locator("#step-0 .btn-primary").click();
  await page.locator("#step-1.active").waitFor({ timeout: 15000 });
  await page.locator("#step-1 .btn-primary").click();
  await page.locator("#step-2.active").waitFor({ timeout: 15000 });
  await page.evaluate(() => window.__calNav(1)); // next month: always has free weekdays
  await page.locator("#cal-grid > div").evaluateAll((cells) => cells.find((c) => c.style.cursor === "pointer")?.click());
  await page.locator("#time-slots button").first().click();
  await page.locator("#request-btn").click();
}

try {
  browser = await chromium.launch({ channel: "chrome" });
  const page = await (await browser.newContext({ viewport: { width: 1300, height: 900 } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));

  const posted = page.waitForResponse((r) => r.url().endsWith("/api/v1/demo-requests"), { timeout: 60000 });
  await fillAndSubmit(page, { name: `test-${run} Person` });
  check((await posted).status() === 201, "form posts to /api/v1/demo-requests and gets 201");
  await page.locator("#step-3.active").waitFor({ timeout: 30000 });
  check(true, "thank-you step shows");
  await page.screenshot({ path: "test-screenshots/e2e-book-demo-done.png" });
  const { data } = await svc.from("demo_requests").select("status,full_name,selected_date,selected_time").ilike("email", email);
  check(data?.length === 1 && data[0].status === "Pending" && !!data[0].selected_date && !!data[0].selected_time, "saved once as Pending with the chosen slot");

  // A bot filling the hidden field: looks accepted, nothing stored.
  await fillAndSubmit(page, { name: `test-${run} Bot`, honeypot: "http://spam.test" });
  await page.locator("#step-3.active").waitFor({ timeout: 30000 });
  const { count } = await svc.from("demo_requests").select("id", { count: "exact", head: true }).ilike("email", email);
  check(count === 1, "a filled honeypot stores nothing");

  check(errors.length === 0, `no page errors (${errors.join(" | ")})`);
} catch (e) {
  failures.push(String(e));
  console.log("FAIL", e);
} finally {
  await browser?.close();
  await svc.from("demo_requests").delete().ilike("email", email);
}
console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL PASSED");
process.exit(failures.length ? 1 : 0);
