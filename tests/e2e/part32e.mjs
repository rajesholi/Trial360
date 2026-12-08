// End-to-end Part 32e (Part 11 hardening): security headers; sign-in through the server with a failed attempt; the first
// signature of a session asks for user ID, password and the e-signature statement (a wrong user ID is refused); the
// second signature in the same session does not ask again; the administrator's password action sends a link instead
// of setting a password; repeated wrong passwords lock the account. DEV only.
// Usage: start `next dev -p 3100` with .env.dev loaded, then: node tests/e2e/part32e.mjs
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";
import { openPanel } from "./lib/nav.mjs";
process.loadEnvFile(".env.dev");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!url.includes("ikjusswwskrkjwxovgza")) throw new Error("not dev");
const svc = createClient(url, process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const run = randomUUID().slice(0, 8);
const email = `e2e-${run}@example.test`, password = `Pw-${randomUUID()}`;
const other = `e2e-${run}-cra@example.test`, otherPw = `Pw-${randomUUID()}`;
const shot = (n) => `test-screenshots/e2e-part32e-${n}.png`;
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
let userIds = [], browser, page;

try {
  const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
  const orgId = must(await svc.from("organizations").insert([{ name: `e2e-${run}`, type: "Sponsor" }]).select("id").single(), "org").data.id;
  must(await svc.from("org_security_settings").insert([{ org_id: orgId, max_failed_attempts: 3, lockout_minutes: 15, change_reason: "e2e" }]), "settings");
  const userId = must(await svc.auth.admin.createUser({ email, password, email_confirm: true }), "user").data.user.id;
  const otherId = must(await svc.auth.admin.createUser({ email: other, password: otherPw, email_confirm: true }), "user2").data.user.id;
  userIds = [userId, otherId];
  must(await svc.from("user_roles").insert([
    { user_id: userId, org_id: orgId, role: "System Administrator", email, full_name: "Sam Signer", is_active: true },
    { user_id: otherId, org_id: orgId, role: "CRA", email: other, full_name: "Casey Cra", is_active: true },
  ]), "roles");
  must(await svc.from("studies").insert([{ org_id: orgId, user_id: userId, study_id: `P32E-${run}`, status: "Active", protocol: "E2E", phase: "Phase III" }]), "study");

  browser = await chromium.launch({ channel: "chrome" });
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 1000 } });
  page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });

  // Security headers (D146).
  const res = await page.request.get("http://localhost:3100/platform");
  const h = res.headers();
  check(h["x-frame-options"] === "SAMEORIGIN" && h["x-content-type-options"] === "nosniff" && /frame-ancestors 'self'/.test(h["content-security-policy"] ?? "")
    && h["referrer-policy"] === "strict-origin-when-cross-origin" && /camera=\(\)/.test(h["permissions-policy"] ?? ""), "security headers are sent");

  // Sign-in through the server: a wrong password, then the right one.
  await page.goto("http://localhost:3100/platform", { waitUntil: "networkidle", timeout: 120000 });
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', "not-my-password");
  await page.getByRole("button", { name: "Log in" }).click();
  await page.getByText("The e-mail or password is not correct").waitFor({ timeout: 30000 });
  check(true, "a wrong password gets the generic message");
  await page.fill('input[type="password"]', password);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.getByRole("button", { name: "All studies" }).or(page.getByText("Choose a study")).first().waitFor({ timeout: 60000 });
  await openPanel(page, "Study lifecycle");
  await page.getByText("Close-out readiness").waitFor({ timeout: 60000 });
  check(true, "signs in through the server");

  await page.getByRole("button", { name: /Advance to Close-out/ }).click();
  let dlg = page.getByRole("dialog", { name: "Move to Close-out" });
  await dlg.locator("textarea").fill("Last patient last visit done");
  await dlg.getByRole("checkbox").check();
  await dlg.getByRole("button", { name: "Move to Close-out" }).click();
  await page.getByText("The study is now Close-out.").waitFor({ timeout: 30000 });

  // First signature of the session: identity dialog with the statement.
  await page.getByRole("button", { name: /Advance to Closed/ }).click();
  dlg = page.getByRole("dialog", { name: "Move to Closed" });
  await dlg.locator("textarea").fill("CSR final, TMF complete");
  await dlg.getByRole("checkbox").check();
  await dlg.locator('input[type="password"]').fill(password);
  await dlg.getByRole("button", { name: "Sign and move to Closed" }).click();
  const id = page.getByRole("dialog", { name: "Confirm your identity to sign" });
  await id.waitFor({ timeout: 30000 });
  check(await id.getByText("legally binding equivalent of my handwritten signature").isVisible(), "first signature shows the e-signature statement");
  const confirmBtn = id.getByRole("button", { name: "Confirm and sign" });
  await id.getByLabel("User ID").fill(other);
  await id.getByLabel("Signing password").fill(password);
  check(await confirmBtn.isDisabled(), "cannot confirm before accepting the statement");
  await id.getByRole("checkbox", { name: "Accept the electronic signature statement" }).check();
  await page.screenshot({ path: shot("identity"), fullPage: true });
  await confirmBtn.click();
  await id.getByRole("alert").filter({ hasText: "The user ID or password is not correct" }).waitFor({ timeout: 30000 });
  check(true, "a wrong user ID is refused");
  await id.getByLabel("User ID").fill(email);
  await confirmBtn.click();
  await page.getByText("The study is now Closed.").waitFor({ timeout: 60000 });
  check(true, "after confirming, the signature goes through");
  const { data: ack } = await svc.from("esignature_acknowledgements").select("statement_version").eq("user_id", userId);
  check(ack?.length === 1, "acceptance recorded");

  // Second signature, same session (archive, also signed): no identity dialog.
  await page.getByRole("button", { name: /Advance to Archived/ }).click();
  dlg = page.getByRole("dialog", { name: "Move to Archived" });
  await dlg.locator("textarea").fill("Retention period started");
  await dlg.locator('input:not([type="password"]):not([type="checkbox"])').last().fill("ARCHIVE");
  await dlg.locator('input[type="password"]').fill(password);
  await dlg.getByRole("button", { name: "Sign and move to Archived" }).click();
  await page.getByText("The study is now Archived.").waitFor({ timeout: 60000 });
  check(!(await id.isVisible()), "second signature in the session needs the password only");

  // Administrator: password action sends a link, no password field.
  await openPanel(page, "User management");
  const row = page.getByRole("row", { name: /Casey Cra/ });
  await row.getByRole("button", { name: "Password" }).click();
  await page.getByText("Password and access").waitFor({ timeout: 30000 });
  check(await page.getByPlaceholder("Min 6 characters").count() === 0, "administrators cannot type a password for a user");
  await page.getByRole("button", { name: "Send reset link" }).click();
  await page.getByText(/Reset link sent|could not be sent/).waitFor({ timeout: 30000 });
  check(true, "send reset link answers");
  const { data: audit } = await svc.from("audit_trail").select("action").eq("user_id", userId).like("action", "Password reset link%");
  check(audit?.length === 1, "reset link request audited");
  await page.getByRole("button", { name: "Close" }).last().click();

  // Lockout: three wrong passwords for the CRA in a fresh browser.
  const p2 = await (await browser.newContext()).newPage();
  await p2.goto("http://localhost:3100/platform", { waitUntil: "networkidle", timeout: 120000 });
  await p2.fill('input[type="email"]', other);
  for (let i = 1; i <= 3; i++) {
    await p2.fill('input[type="password"]', `wrong-${i}`);
    await p2.getByRole("button", { name: "Log in" }).click();
    await p2.getByText(i < 3 ? "The e-mail or password is not correct" : /Your account is locked/).first().waitFor({ timeout: 30000 });
  }
  check(true, "third wrong password locks the account");
  await p2.fill('input[type="password"]', otherPw);
  await p2.getByRole("button", { name: "Log in" }).click();
  await p2.getByText(/Your account is locked/).first().waitFor({ timeout: 30000 });
  check(true, "even the right password is refused while locked");
  await p2.screenshot({ path: shot("locked"), fullPage: true });

  // "Forgot password?" answers without revealing anything.
  await p2.getByRole("button", { name: "Forgot password?" }).click();
  await p2.getByText(/If an account exists for that address/).waitFor({ timeout: 30000 });
  check(true, "forgot password answers generically");

  check(errors.length === 0, `no page errors ${JSON.stringify(errors)}`);
} catch (e) {
  failures.push(e.message.split("\n")[0]);
  console.log(`FAIL ${e.message}`);
  if (page) await page.screenshot({ path: shot("error") }).catch(() => {});
} finally {
  if (browser) await browser.close().catch(() => {});
  for (const id of userIds) {
    await svc.auth.admin.updateUserById(id, { ban_duration: "none" }).catch(() => {});
    await svc.from("user_roles").update({ is_active: false }).eq("user_id", id);
  }
  console.log("cleaned up");
  if (failures.length) { console.log(`\n${failures.length} FAILED`); process.exitCode = 1; } else console.log("\nALL PASSED");
}
