// Part 62d: in a real browser (DEV Supabase only), a Site360 user opens Help > Support ticket, sees the empty list, can't
// send until the subject and description are long enough, sends a ticket, sees it Open in the list, and after the
// support team replies (written in the admin route's line format) sees the reply as "Trial360 support" without the
// support person's email. No email is sent (RESEND_API_KEY is blanked for the test server).
// Usage: node tests/e2e/site360-support.mjs   (starts its own `next dev` on port 3100 with .env.dev)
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
const shot = (p, n) => p.screenshot({ path: `test-screenshots/e2e-p62d-${n}.png`, fullPage: true });
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
const coord = { email: `e2e-p62d-c-${run}@example.test`, password: `Pw-${randomUUID()}` };
const SUBJECT = `ISF upload spins ${run}`;
const SUPPORT_EMAIL = "support-person@trial360os.test";
let orgId, siteId, server, browser;
const userIds = [];

function startServer() {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, SUPABASE_SERVICE_ROLE_KEY: process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, PORT: String(PORT), RESEND_API_KEY: "" };
    server = spawn("npx", ["next", "dev", "-p", String(PORT)], { env, shell: true });
    const timer = setTimeout(() => reject(new Error("server start timeout")), 180000);
    server.stdout.on("data", (d) => { if (/Ready|ready in|Local:/i.test(String(d))) { clearTimeout(timer); resolve(); } });
    server.stderr.on("data", (d) => process.stderr.write(String(d).slice(0, 300)));
  });
}
async function signIn(page, u) {
  await page.goto(`${BASE}/site360/login`, { waitUntil: "networkidle", timeout: 180000 });
  await page.fill('input[type="email"]', u.email);
  await page.fill('input[type="password"]', u.password);
  await page.getByRole("button", { name: /sign in/i }).first().click();
  await page.waitForURL(/\/site360(\/)?$/, { timeout: 60000 }).catch(() => {});
}
async function openSupport(page) {
  await page.goto(`${BASE}/site360?view=ticket`, { waitUntil: "networkidle", timeout: 120000 });
  await page.getByText("New ticket", { exact: true }).waitFor({ timeout: 90000 });
}

try {
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-p62d-${run}`, type: "Site" }]).select("id").single(), "org").data.id;
  coord.id = must(await svc.auth.admin.createUser({ email: coord.email, password: coord.password, email_confirm: true }), "user").data.user.id;
  userIds.push(coord.id);
  must(await svc.from("user_roles").insert([{ user_id: coord.id, org_id: orgId, role: "Site Coordinator", email: coord.email, full_name: "Casey Coord", is_active: true }]), "role");
  siteId = must(await svc.from("sites").insert([{ org_id: orgId, site_name: `E2E Site ${run}`, site_code: "101", pi_name: "Dr Pat Lee", status: "Active" }]).select("id").single(), "site").data.id;

  await startServer();
  browser = await chromium.launch({ channel: "chrome" });
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });

  // 1. Empty state, and the Help menu leads here.
  await signIn(page, coord);
  await page.getByRole("button", { name: "Help" }).click();
  await page.getByRole("menuitem", { name: "Support ticket" }).click();
  await page.getByText("New ticket", { exact: true }).waitFor({ timeout: 60000 });
  check(true, "Help > Support ticket opens the Support page");
  check(await page.getByText("No tickets yet.", { exact: false }).waitFor({ timeout: 30000 }).then(() => true, () => false), "empty list says no tickets yet");
  const sendBtn = page.getByRole("button", { name: "Send ticket" });
  check(await sendBtn.isDisabled(), "Send is disabled while the form is empty");
  check(await page.getByText("What happens next:").isVisible(), "'What happens next' is shown before sending");
  await shot(page, "1-empty");

  // 2. Too short, then valid.
  await page.getByLabel("Subject").fill("ab");
  await page.getByLabel("Description").fill("short");
  check(await sendBtn.isDisabled(), "Send stays disabled for a too-short subject and description");
  await page.getByLabel("Subject").fill(SUBJECT);
  await page.getByLabel("Description").fill("The ISF upload button spins and never finishes for a 3 MB PDF.");
  await page.getByLabel("Priority").selectOption("High");
  check(await sendBtn.isEnabled(), "Send is enabled once the form is valid");
  await sendBtn.click();
  await page.getByRole("status").filter({ hasText: "Ticket sent" }).waitFor({ timeout: 30000 });
  check(true, "a success message is shown");
  const row = page.getByRole("button", { name: new RegExp(SUBJECT) });
  await row.waitFor({ timeout: 30000 });
  check((await row.innerText()).includes("Open") && (await row.innerText()).includes("High"), "the ticket is listed as Open, High");
  check(await page.getByLabel("Subject").inputValue() === "", "the form is cleared after sending");
  await shot(page, "2-sent");

  // 3. The server set the person, site and status.
  const { data: t } = await svc.from("site360_support_tickets").select("id, created_by_email, site_id, status").eq("org_id", orgId).eq("title", SUBJECT).single();
  check(t?.created_by_email === coord.email && t?.site_id === siteId && t?.status === "Open", "the ticket row has the server-set person, site and status");

  // 4. Support replies (same line format as POST /api/v1/admin/site360/tickets/:id/replies); the site sees it.
  const stamp = new Date().toISOString().replace("T", " ").slice(0, 19) + " UTC";
  must(await svc.from("site360_support_tickets").update({ status: "In progress", replies: `[${stamp} - ${SUPPORT_EMAIL} (Site360 Support)]: We are looking at it. Please try Chrome meanwhile.` }).eq("id", t.id), "reply");
  await openSupport(page);
  const row2 = page.getByRole("button", { name: new RegExp(SUBJECT) });
  await row2.waitFor({ timeout: 30000 });
  check((await row2.innerText()).includes("In progress") && (await row2.innerText()).includes("1 reply"), "the list shows In progress and 1 reply");
  await row2.click();
  check(await page.getByText("We are looking at it. Please try Chrome meanwhile.").isVisible(), "the reply text is shown");
  check(await page.getByText("Trial360 support", { exact: false }).first().isVisible(), "the reply is from 'Trial360 support'");
  check(!(await page.content()).includes(SUPPORT_EMAIL), "the support person's email is not shown");
  await shot(page, "3-reply");

  check(errors.length === 0, `no page errors${errors.length ? `: ${errors.join(" | ")}` : ""}`);
} catch (e) {
  console.error("E2E aborted:", e);
  failures.push(String(e?.message ?? e));
} finally {
  if (browser) await browser.close();
  if (orgId) await svc.from("site360_support_tickets").delete().eq("org_id", orgId);
  if (siteId) await svc.from("sites").delete().eq("id", siteId);
  if (orgId) await svc.from("user_roles").delete().eq("org_id", orgId);
  for (const id of userIds) await svc.auth.admin.deleteUser(id);
  if (orgId) await svc.from("organizations").delete().eq("id", orgId);
  if (server) { if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(server.pid), "/T", "/F"], { shell: true }); else server.kill(); }
  console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL PASSED");
  process.exit(failures.length ? 1 : 0);
}
