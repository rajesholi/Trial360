// Part 43 (docs/part43-plan.md): the /admin console in a real browser, DEV Supabase only.
// A platform admin who belongs to no organisation sees a client organisation, opens its client page, and replies to
// its ticket. Usage: start `next dev -p 3100` with .env.dev loaded, then: node tests/e2e/admin-console.mjs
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
const shot = (n) => `test-screenshots/e2e-admin-${n}.png`;
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
const password = `Admin-${run}-2026`;
const opEmail = `test-${run}-e2e-operator@example.test`;
const clientEmail = `test-${run}-e2e-client@example.test`;
const orgName = `test-${run}-E2E Client`;
const userIds = [];
let orgId, ticketId, browser;

async function user(email) {
  const { data, error } = await svc.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  userIds.push(data.user.id);
  return data.user.id;
}

try {
  // Setup: a client organisation with a founder, a study and an open ticket; a platform admin in no organisation.
  const clientId = await user(clientEmail);
  orgId = (await svc.from("organizations").insert([{ name: orgName, type: "CRO", created_by: clientId }]).select("id").single()).data.id;
  await svc.from("user_roles").insert([{ user_id: clientId, org_id: orgId, role: "System Administrator", email: clientEmail, is_active: true }]);
  await svc.from("studies").insert([{ org_id: orgId, user_id: clientId, study_id: `E2E${run.slice(0, 4)}`, protocol: "E2E protocol", phase: "Phase 2", status: "Active" }]);
  ticketId = (await svc.from("support_tickets").insert([{ org_id: orgId, created_by: clientId, created_by_email: clientEmail, title: `E2E ticket ${run}`, description: "Need help", priority: "High", status: "Open" }]).select("id").single()).data.id;
  await user(opEmail);
  await svc.from("admin_users").insert([{ email: opEmail, is_active: true }]);

  browser = await chromium.launch({ channel: "chrome" });
  const page = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });

  await page.goto(`${base}/admin`, { waitUntil: "networkidle", timeout: 180000 });
  await page.fill('input[type="email"]', opEmail);
  await page.fill('input[type="password"]', password);
  await page.getByRole("button", { name: /Sign in to Admin Portal/ }).click();
  // Part 44: a new admin must set up two-factor sign-in before the portal opens.
  await page.getByText("Set up two-factor sign-in").waitFor({ timeout: 60000 });
  const secret = (await page.getByTestId("mfa-secret").textContent({ timeout: 60000 })).trim();
  check(!(await page.getByRole("heading", { name: "Admin Dashboard" }).count()), "portal stays closed until two-factor is set up");
  await page.fill('input[aria-label="Authenticator code"]', totp(secret));
  await page.getByRole("button", { name: "Turn on and continue" }).click();
  await page.getByRole("heading", { name: "Admin Dashboard" }).waitFor({ timeout: 60000 });
  await page.getByText("Loading client data…").waitFor({ state: "detached", timeout: 60000 });
  check(!(await page.getByText(/could not be loaded/).count()), "dashboard loads with no error banner");
  await page.screenshot({ path: shot("dashboard") });

  // Clients: the admin is not a member, but the client organisation is listed.
  await page.getByRole("button", { name: /Clients/ }).click();
  await page.fill('input[placeholder="Search organisations..."]', orgName);
  const row = page.getByRole("row", { name: new RegExp(orgName) });
  await row.waitFor({ timeout: 30000 });
  check(await row.isVisible(), "client organisation listed for an admin outside it");
  await page.screenshot({ path: shot("clients") });

  // Client page
  await row.click();
  await page.waitForURL(`**/admin/clients/${orgId}`, { timeout: 60000 });
  await page.getByRole("heading", { name: orgName }).waitFor({ timeout: 60000 });
  check(await page.getByText(clientEmail).first().isVisible(), "client page lists the client's user");
  check(await page.getByText(`E2E${run.slice(0, 4)}`).first().isVisible(), "client page lists the study");
  check(await page.getByText("Organisation set up").isVisible() && await page.getByText("First study").isVisible(), "onboarding timeline shown");
  check(await page.getByText("Onboarding").first().isVisible(), "onboarding badge shown");
  await page.screenshot({ path: shot("client-page"), fullPage: true });

  // Reply to the client's ticket from All Tickets.
  await page.getByText("Back to Admin Portal").click();
  await page.getByRole("heading", { name: "Admin Dashboard" }).waitFor({ timeout: 60000 });
  await page.getByRole("button", { name: /All Tickets/ }).click();
  await page.getByText(`E2E ticket ${run}`).first().click();
  await page.fill('textarea[placeholder="Type your reply to the client..."]', "We are looking into it.");
  await page.getByRole("button", { name: "Send Reply" }).click();
  // The typed text is in the textarea too, so wait for the conversation bubble itself (and the box to clear).
  await page.getByText("Conversation", { exact: true }).waitFor({ timeout: 60000 });
  check(await page.getByText(/\(TMF360 Support\) ·/).first().isVisible(), "staff reply appears in the conversation");
  check(await page.locator('textarea[placeholder="Type your reply to the client..."]').inputValue() === "", "reply box clears after sending");
  const { data: rep } = await svc.from("support_ticket_replies").select("is_staff,author_email").eq("ticket_id", ticketId);
  check(rep?.length === 1 && rep[0].is_staff && rep[0].author_email === opEmail, "reply stored as a staff row by the admin");
  const { data: tk } = await svc.from("support_tickets").select("status").eq("id", ticketId).single();
  check(tk?.status === "In progress", "ticket moved to In progress");
  await page.screenshot({ path: shot("ticket-reply") });

  check(errors.length === 0, `no page errors (${errors.join(" | ")})`);
} catch (e) {
  failures.push(String(e));
  console.log("FAIL", e);
} finally {
  await browser?.close();
  await svc.from("admin_users").delete().eq("email", opEmail);
  // Ticket replies are append-only, so the ticket and organisation stay on DEV (named test-<run>).
  if (orgId) await svc.from("studies").delete().eq("org_id", orgId);
  if (orgId) await svc.from("user_roles").delete().eq("org_id", orgId);
  for (const id of userIds) await svc.auth.admin.deleteUser(id);
}
console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL PASSED");
process.exit(failures.length ? 1 : 0);
