// End-to-end Part 32d: the public trust page states the current position and takes an evidence-pack request; the status
// endpoint answers; a recorded release shows in "Releases & validation" with its impact. DEV only.
// Usage: start `next dev -p 3100` with .env.dev loaded, then: node tests/e2e/part32d.mjs
import { randomBytes, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";
process.loadEnvFile(".env.dev");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!url.includes("ikjusswwskrkjwxovgza")) throw new Error("not dev");
const svc = createClient(url, process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const run = randomUUID().slice(0, 8);
const email = `e2e-${run}@example.test`, password = `Pw-${randomUUID()}`;
const version = randomBytes(20).toString("hex");
const shot = (n) => `test-screenshots/e2e-part32d-${n}.png`;
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
let userId, browser, page;

try {
  const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
  const orgId = must(await svc.from("organizations").insert([{ name: `e2e-${run}`, type: "Sponsor" }]).select("id").single(), "org").data.id;
  userId = must(await svc.auth.admin.createUser({ email, password, email_confirm: true }), "user").data.user.id;
  must(await svc.from("user_roles").insert([{ user_id: userId, org_id: orgId, role: "TMF Lead", email, full_name: "Rel Reader", is_active: true }]), "role");
  must(await svc.from("system_releases").insert([{ version, title: `E2E release ${run}`, summary: "Electronic signature identity check added.",
    impact: "retest", requirement_ids: ["SIG-01"], customer_action: "Re-run the signature scenarios.", iq_result: "PASS 150/150" }]), "release");

  browser = await chromium.launch({ channel: "chrome" });
  page = await (await browser.newContext({ viewport: { width: 1400, height: 1000 } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));

  const st = await page.request.get("http://localhost:3100/api/status");
  check(st.status() === 200 && (await st.json()).status === "ok", "status endpoint answers ok");

  await page.goto("http://localhost:3100/trust", { waitUntil: "networkidle", timeout: 120000 });
  check(await page.getByText("Where we stand today").isVisible(), "trust page loads");
  check(await page.getByRole("row", { name: /SOC 2 \/ ISO 27001.*Not yet/ }).isVisible(), "trust page says SOC 2 is not yet held");
  const send = page.getByRole("button", { name: "Request evidence pack" });
  check(await send.isDisabled(), "request needs name, e-mail and company");
  await page.getByLabel("Name").fill("Quality Lead");
  await page.getByLabel("Work e-mail").fill(`qa-${run}@sponsor.example`);
  await page.getByLabel("Company").fill(`Sponsor ${run}`);
  await send.click();
  await page.getByText("We will reply by e-mail with the NDA").waitFor({ timeout: 30000 });
  const { data: req } = await svc.from("trust_requests").select("company").eq("email", `qa-${run}@sponsor.example`);
  check(req?.length === 1, "request stored");
  await page.screenshot({ path: shot("trust"), fullPage: true });

  await page.goto("http://localhost:3100/platform", { waitUntil: "networkidle", timeout: 120000 });
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', password);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.getByRole("button", { name: "Releases & validation" }).click({ timeout: 60000 });
  await page.getByText(`E2E release ${run}`).waitFor({ timeout: 30000 });
  const card = page.locator("div").filter({ has: page.getByText(`E2E release ${run}`, { exact: true }) }).filter({ hasText: "IQ on production" }).last();
  check(await card.getByText("Impact: Re-test").isVisible(), "release shows its validation impact");
  check(await card.getByText("Re-run the signature scenarios.").isVisible(), "release shows what the customer should do");
  await page.screenshot({ path: shot("releases"), fullPage: true });
  check(errors.length === 0, `no page errors ${JSON.stringify(errors)}`);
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
