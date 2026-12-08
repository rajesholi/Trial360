// Fix 14: in a real browser (DEV Supabase only), a Site360 sign-up link sent to an email that already has a TMF360
// account explains the problem and offers no dead-end "Log in" link; the link stays unused.
// Usage: node tests/e2e/signup-existing-email.mjs   (starts its own `next dev` on port 3100 with .env.dev)
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";
process.loadEnvFile(".env.dev");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!url.includes("ikjusswwskrkjwxovgza")) throw new Error("not dev");
const svc = createClient(url, process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const PORT = 3100;
const BASE = `http://localhost:${PORT}`;
const run = randomUUID().slice(0, 8);
mkdirSync("test-screenshots", { recursive: true });
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
const email = `e2e-f14-${run}@example.test`;
const token = `e2e-f14-${run}-${randomUUID().replace(/-/g, "")}`;
let orgId, userId, server, browser;

function startServer() {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, SUPABASE_SERVICE_ROLE_KEY: process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, PORT: String(PORT), RESEND_API_KEY: "" };
    server = spawn("npx", ["next", "dev", "-p", String(PORT)], { env, shell: true });
    const timer = setTimeout(() => reject(new Error("server start timeout")), 180000);
    server.stdout.on("data", (d) => { if (/Ready|ready in|Local:/i.test(String(d))) { clearTimeout(timer); resolve(); } });
    server.stderr.on("data", (d) => process.stderr.write(String(d).slice(0, 300)));
  });
}

try {
  // A TMF360 (Sponsor) account, then a Site360 sign-up link sent to the same email.
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-f14-${run}`, type: "Sponsor" }]).select("id").single(), "org").data.id;
  userId = must(await svc.auth.admin.createUser({ email, password: `Pw-${randomUUID()}`, email_confirm: true }), "user").data.user.id;
  must(await svc.from("user_roles").insert([{ user_id: userId, org_id: orgId, role: "System Administrator", email, full_name: "Tess Tmf", is_active: true }]), "role");
  must(await svc.from("site360_signup_tokens").insert([{ token, site_name: `e2e-f14-${run}`, email, expires_at: new Date(Date.now() + 86400000).toISOString(), used: false, created_by: "e2e" }]), "token");

  await startServer();
  browser = await chromium.launch({ channel: "chrome" });
  const page = await (await browser.newContext({ viewport: { width: 1300, height: 900 } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await page.goto(`${BASE}/site360/signup?token=${token}`, { waitUntil: "networkidle", timeout: 180000 });
  await page.locator("#full_name").waitFor({ timeout: 60000 });
  await page.fill("#full_name", "Tess Tmf");
  await page.fill("#password", "LongPassword123");
  await page.fill("#confirm", "LongPassword123");
  await page.locator('button[type="submit"]').click();
  const msg = page.getByText(/already used for a TMF360 account/);
  await msg.waitFor({ timeout: 60000 });
  check(true, "the page explains the email is already used for TMF360");
  check(await page.getByText(/send it to a different email address/).isVisible(), "it says what to do (ask for a different email)");
  check(await page.getByRole("link", { name: "Log in" }).count() === 0, "no dead-end 'Log in' link");
  await page.screenshot({ path: "test-screenshots/e2e-f14-signup-tmf-email.png", fullPage: true });

  const { data } = await svc.rpc("check_site360_signup_token", { p_token: token });
  check(data?.[0]?.status === "valid", "the sign-up link is not used up");
  check(errors.length === 0, `no page errors${errors.length ? `: ${errors.join(" | ")}` : ""}`);
} catch (e) {
  console.error("E2E aborted:", e);
  failures.push(String(e?.message ?? e));
} finally {
  if (browser) await browser.close();
  await svc.from("site360_signup_tokens").delete().eq("token", token);
  if (orgId) await svc.from("user_roles").delete().eq("org_id", orgId);
  if (userId) await svc.auth.admin.deleteUser(userId);
  if (orgId) await svc.from("organizations").delete().eq("id", orgId);
  if (server) { if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(server.pid), "/T", "/F"], { shell: true }); else server.kill(); }
  console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL PASSED");
  process.exit(failures.length ? 1 : 0);
}
