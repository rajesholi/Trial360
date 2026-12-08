// Part 43 F: /site360/admin in a real browser, DEV Supabase only. A platform admin outside any site sees a Site360
// site, its user and study, and replies to its ticket (stamped by the server).
// Usage: start `next dev -p 3100` with .env.dev loaded, then: node tests/e2e/admin-site360.mjs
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
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
const password = `Admin-${run}-2026`;
const opEmail = `test-${run}-s3op@example.test`;
const coEmail = `test-${run}-s3co@example.test`;
const siteName = `test-${run} E2E Site`;
const userIds = [];
let orgId, siteId, studyId, ticketId, browser;

async function user(email) {
  const { data, error } = await svc.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  userIds.push(data.user.id);
  return data.user.id;
}

try {
  const coId = await user(coEmail);
  orgId = (await svc.from("organizations").insert([{ name: `test-${run}-s3org`, type: "Site", created_by: coId }]).select("id").single()).data.id;
  await svc.from("user_roles").insert([{ user_id: coId, org_id: orgId, role: "Site Coordinator", email: coEmail, is_active: true }]);
  studyId = (await svc.from("studies").insert([{ org_id: orgId, user_id: coId, study_id: `S3${run.slice(0, 4)}`, protocol: "P", phase: "Phase 2", status: "Active" }]).select("id").single()).data.id;
  siteId = (await svc.from("sites").insert([{ org_id: orgId, site_name: siteName, site_code: "E2E", country: "US", city: "Austin" }]).select("id").single()).data.id;
  await svc.from("site_studies").insert([{ site_id: siteId, study_id: studyId, org_id: orgId }]);
  ticketId = (await svc.from("site360_support_tickets").insert([{ org_id: orgId, site_id: siteId, created_by_email: coEmail, title: `S3 ticket ${run}`, description: "Help", priority: "High", status: "Open" }]).select("id").single()).data.id;
  await user(opEmail);
  await svc.from("admin_users").insert([{ email: opEmail, is_active: true }]);
  // Part 44: this admin already has an authenticator, so the browser asks for the code.
  const opDb = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  await opDb.auth.signInWithPassword({ email: opEmail, password });
  const { data: enrol } = await opDb.auth.mfa.enroll({ factorType: "totp", friendlyName: "e2e" });
  const { error: vErr } = await opDb.auth.mfa.challengeAndVerify({ factorId: enrol.id, code: totp(enrol.totp.secret) });
  if (vErr) throw vErr;
  const secret = enrol.totp.secret;
  const usedWindow = Math.floor(Date.now() / 30000);

  browser = await chromium.launch({ channel: "chrome" });
  const page = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await page.goto(`${base}/site360/admin`, { waitUntil: "networkidle", timeout: 180000 });
  await page.fill('input[type="email"]', opEmail);
  await page.fill('input[type="password"]', password);
  await page.getByRole("button", { name: /Sign in to Admin Portal/ }).click();
  await page.getByText("Enter the 6-digit code from your authenticator app.").waitFor({ timeout: 60000 });
  check(!(await page.getByRole("heading", { name: "Admin Dashboard" }).count()), "portal stays closed until the code is entered");
  await page.fill('input[aria-label="Authenticator code"]', "000000");
  await page.getByRole("button", { name: "Verify" }).click();
  check(await page.getByText(/not correct/).waitFor({ timeout: 30000 }).then(() => true, () => false), "a wrong code is refused");
  while (Math.floor(Date.now() / 30000) === usedWindow) await new Promise((r) => setTimeout(r, 1000)); // a fresh code
  await page.fill('input[aria-label="Authenticator code"]', totp(secret));
  await page.getByRole("button", { name: "Verify" }).click();
  await page.getByRole("heading", { name: "Admin Dashboard" }).waitFor({ timeout: 60000 });
  await page.getByText("Loading client data…").waitFor({ state: "detached", timeout: 60000 });
  check(!(await page.getByText(/could not be loaded/).count()), "dashboard loads with no error banner");

  await page.getByRole("button", { name: /Sites/ }).click();
  await page.fill('input[placeholder="Search sites..."]', siteName);
  const row = page.getByRole("row", { name: new RegExp(siteName) });
  await row.waitFor({ timeout: 30000 });
  check(await row.isVisible(), "site listed for an admin outside it");
  await page.screenshot({ path: "test-screenshots/e2e-admin-site360-sites.png" });

  await page.getByRole("button", { name: /All Users/ }).click();
  check(await page.getByRole("row", { name: new RegExp(coEmail) }).getByText(siteName).isVisible(), "site user listed with the site name");
  await page.getByRole("button", { name: /Studies/ }).click();
  check(await page.getByRole("row", { name: new RegExp(`S3${run.slice(0, 4)}`) }).getByText(siteName).isVisible(), "study listed with the site name");

  await page.getByRole("button", { name: /All Tickets/ }).click();
  await page.getByText(`S3 ticket ${run}`).first().click();
  await page.fill('textarea[placeholder="Type your reply to the site..."]', "Looking into it.");
  await page.getByRole("button", { name: "Send Reply" }).click();
  await page.getByText(/UTC - .*\(Site360 Support\)\]: Looking into it\./).waitFor({ timeout: 60000 });
  check(true, "server-stamped staff reply shows in the conversation");
  const { data: tk } = await svc.from("site360_support_tickets").select("status,replies").eq("id", ticketId).single();
  check(tk?.status === "In progress" && /UTC - /.test(tk?.replies ?? ""), "ticket In progress, reply stamped in UTC by the server");
  await page.screenshot({ path: "test-screenshots/e2e-admin-site360-ticket.png" });

  check(errors.length === 0, `no page errors (${errors.join(" | ")})`);
} catch (e) {
  failures.push(String(e));
  console.log("FAIL", e);
} finally {
  await browser?.close();
  await svc.from("admin_users").delete().eq("email", opEmail);
  if (ticketId) await svc.from("site360_support_tickets").delete().eq("id", ticketId);
  if (siteId) { await svc.from("site_studies").delete().eq("site_id", siteId); await svc.from("sites").delete().eq("id", siteId); }
  if (studyId) await svc.from("studies").delete().eq("id", studyId);
  if (orgId) { await svc.from("user_roles").delete().eq("org_id", orgId); await svc.from("organizations").delete().eq("id", orgId); }
  for (const id of userIds) await svc.auth.admin.deleteUser(id);
}
console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL PASSED");
process.exit(failures.length ? 1 : 0);
