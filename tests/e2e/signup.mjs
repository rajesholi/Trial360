// End-to-end TMF360 sign-up (invite only): real browser, DEV Supabase only.
// Usage: start `next dev -p 3100` with .env.dev loaded (SUPABASE_SERVICE_ROLE_KEY=$DEV_SUPABASE_SERVICE_ROLE_KEY), then: node tests/e2e/signup.mjs
import { randomBytes, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";
process.loadEnvFile(".env.dev");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL, anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!url.includes("ikjusswwskrkjwxovgza")) throw new Error("not dev");
const svc = createClient(url, process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const base = "http://localhost:3100";
const run = randomUUID().slice(0, 8);
const shot = (n) => `test-screenshots/e2e-signup-${n}.png`;
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
const tokens = [], s3Tokens = [], userIds = [], leadIds = [];
const password = `Signup-${run}-2026`;
let browser;

async function makeToken({ email = "", expired = false } = {}) {
  const token = randomBytes(32).toString("hex");
  const expires_at = new Date(Date.now() + (expired ? -1 : 7) * 86_400_000).toISOString();
  const { error } = await svc.from("signup_tokens").insert([{ token, org_name: `E2E Org ${run}`, email, expires_at, created_by: "e2e" }]);
  if (error) throw new Error(`token: ${error.message}`);
  tokens.push(token);
  return token;
}
const tokenRow = async (token) => (await svc.from("signup_tokens").select("used_at, used_by").eq("token", token).single()).data;
const post = (body) => fetch(`${base}/api/v1/signup`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
  .then(async (r) => ({ status: r.status, body: await r.json() }));

try {
  browser = await chromium.launch({ channel: "chrome" });
  const page = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });

  // Bad and expired links
  await page.goto(`${base}/signup?token=nope`, { waitUntil: "networkidle", timeout: 120000 });
  check(await page.getByText("This link isn't valid").isVisible(), "unknown token shows the invalid screen");
  await page.goto(`${base}/signup?token=${await makeToken({ expired: true })}`, { waitUntil: "networkidle" });
  check(await page.getByText("This link has expired").isVisible(), "expired token shows the expired screen");
  await page.screenshot({ path: shot("expired") });

  // Full sign-up with an invited email
  const invited = `e2e-signup-${run}@example.test`;
  const token = await makeToken({ email: invited });
  await page.goto(`${base}/signup?token=${token}`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Create your account" }).waitFor();
  check(await page.getByText(`E2E Org ${run}`).first().isVisible(), "organisation name from the link is shown");
  check(await page.locator("#email").inputValue() === invited && await page.locator("#email").getAttribute("readonly") !== null, "invited email is filled in and locked");
  const submit = page.getByRole("button", { name: /Create account/ });
  check(await submit.isDisabled(), "submit disabled while the form is empty");
  await page.fill("#full_name", "Sam Signup");
  await page.fill("#password", "short1");
  await page.fill("#confirm", "short1");
  check(await submit.isDisabled(), "submit disabled with a password that breaks the rules");
  await page.screenshot({ path: shot("form-invalid") });
  await page.fill("#password", password);
  await page.fill("#confirm", password);
  check(await submit.isEnabled(), "submit enabled once everything is valid");
  check(await page.getByText("What happens next:").isVisible(), "'What happens next' line shown");
  await page.screenshot({ path: shot("form-valid") });
  await submit.click();
  await page.waitForURL(/\/setup/, { timeout: 60000 });
  check(true, "signed in and sent to /setup");
  const used = await tokenRow(token);
  const { data: users } = await svc.auth.admin.listUsers({ perPage: 1000 });
  const user = users.users.find((u) => u.email === invited);
  if (user) userIds.push(user.id);
  check(!!user?.email_confirmed_at, "account created and already confirmed");
  check(!!used?.used_at && used?.used_by === user?.id, "link marked used, with the account that used it");

  // Reusing the link
  await page.context().clearCookies();
  await page.evaluate(() => localStorage.clear());
  await page.goto(`${base}/signup?token=${token}`, { waitUntil: "networkidle" });
  check(await page.getByText("This link has already been used").isVisible(), "used link shows the already-used screen");
  const again = await post({ token, full_name: "Again", email: "", password });
  check(again.status === 410, "API refuses a used link");

  // The invited email wins over what the browser sends
  const forged = await post({ token: await makeToken({ email: `e2e-locked-${run}@example.test` }), full_name: "F", email: `e2e-forged-${run}@example.test`, password });
  check(forged.status === 200 && forged.body.email === `e2e-locked-${run}@example.test`, "account uses the invited email, not the one sent");
  const forgedUser = (await svc.auth.admin.listUsers({ perPage: 1000 })).data.users;
  for (const u of forgedUser) if (u.email?.includes(`-${run}@example.test`) && !userIds.includes(u.id)) userIds.push(u.id);
  check(!forgedUser.some((u) => u.email === `e2e-forged-${run}@example.test`), "no account for the forged email");

  // An existing account: refused, and the link stays usable
  const dupToken = await makeToken({ email: invited });
  const dup = await post({ token: dupToken, full_name: "Dup", email: "", password });
  check(dup.status === 409, "existing account is refused with a conflict");
  check((await tokenRow(dupToken))?.used_at === null, "link freed again after a failed sign-up");

  // Weak password refused by the server too
  const weak = await post({ token: dupToken, full_name: "W", email: "", password: "abcdefghijkl" });
  check(weak.status === 400 && weak.body.error?.details?.some((d) => d.path === "password"), "server enforces the password rules");

  // Browsers cannot spend tokens directly any more
  const anonDb = createClient(url, anon, { auth: { persistSession: false } });
  const spend = await anonDb.rpc("use_signup_token", { p_token: dupToken });
  check(!!spend.error, "visitors cannot call use_signup_token");
  check((await anonDb.rpc("check_signup_token", { p_token: dupToken })).data?.[0]?.status === "valid", "visitors can still check a link");

  // Revoking (Admin → Token History): inline confirmation, server route, database time
  const signedIn = createClient(url, anon, { auth: { persistSession: false } });
  await signedIn.auth.signInWithPassword({ email: invited, password });
  const write = await signedIn.from("signup_tokens").update({ used_at: new Date().toISOString() }).eq("token", dupToken).select("id");
  check(!write.error ? (write.data ?? []).length === 0 : true, "signed-in users cannot edit tokens directly");
  const notAdmin = await fetch(`${base}/api/v1/signup-links/${(await svc.from("signup_tokens").select("id").eq("token", dupToken).single()).data.id}/revoke`,
    { method: "POST", headers: { Authorization: `Bearer ${(await signedIn.auth.getSession()).data.session.access_token}` } });
  check(notAdmin.status === 403, "only platform admins can revoke");

  const adminEmail = `e2e-admin-${run}@example.test`;
  const adminId = (await svc.auth.admin.createUser({ email: adminEmail, password, email_confirm: true })).data.user.id;
  userIds.push(adminId);
  await svc.from("admin_users").insert([{ email: adminEmail, full_name: "E2E Admin", is_active: true }]);
  const revokeOrg = `E2E Revoke ${run}`;
  const revokeToken = randomBytes(32).toString("hex");
  await svc.from("signup_tokens").insert([{ token: revokeToken, org_name: revokeOrg, email: "", expires_at: new Date(Date.now() + 7 * 86_400_000).toISOString(), created_by: "e2e" }]);
  tokens.push(revokeToken);

  await page.goto(`${base}/admin`, { waitUntil: "networkidle" });
  await page.fill('input[type="email"]', adminEmail);
  await page.fill('input[type="password"]', password);
  await page.getByRole("button", { name: "Sign in to Admin Portal" }).click();
  await page.getByRole("button", { name: "Token History" }).click();
  const row = page.locator("tr", { hasText: revokeOrg });
  await row.getByRole("button", { name: "Revoke" }).click();
  check(await row.getByText("What happens next:").isVisible(), "revoke asks for confirmation on the page");
  await page.screenshot({ path: shot("revoke-confirm") });
  await row.getByRole("button", { name: "Revoke link" }).click();
  await page.getByText("Link revoked. It no longer works.").waitFor({ timeout: 30000 });
  check(await row.getByText("Revoked", { exact: true }).isVisible(), "row shows Revoked");
  const revoked = (await svc.from("signup_tokens").select("revoked_at, revoked_by, used_at").eq("token", revokeToken).single()).data;
  check(!!revoked?.revoked_at && revoked?.revoked_by === adminEmail && revoked?.used_at === null, "revoke recorded with time and admin, not as 'used'");
  await page.screenshot({ path: shot("revoked") });
  await page.goto(`${base}/signup?token=${revokeToken}`, { waitUntil: "networkidle" });
  check(await page.getByText("This link was cancelled").isVisible(), "revoked link shows the cancelled screen");
  const lateSignup = await post({ token: revokeToken, full_name: "Late", email: `e2e-late-${run}@example.test`, password });
  check(lateSignup.status === 410, "API refuses a revoked link");

  // Site360: same flow on its own link table
  const s3Email = `e2e-s3-${run}@example.test`;
  const s3Token = randomBytes(24).toString("base64url");
  await svc.from("site360_signup_tokens").insert([{ token: s3Token, site_name: `E2E Site ${run}`, email: s3Email, expires_at: new Date(Date.now() + 7 * 86_400_000).toISOString(), used: false, created_by: "e2e" }]);
  s3Tokens.push(s3Token);
  check(((await anonDb.from("site360_signup_tokens").select("token").limit(1)).data ?? []).length === 0, "visitors cannot list Site360 links");
  await page.context().clearCookies();
  await page.evaluate(() => localStorage.clear());
  await page.goto(`${base}/site360/signup?token=${s3Token}`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Create your account" }).waitFor();
  check(await page.getByText(`E2E Site ${run}`).first().isVisible() && await page.locator("#email").inputValue() === s3Email, "Site360 link opens the form with site name and locked email");
  await page.screenshot({ path: shot("site360-form") });
  await page.fill("#full_name", "Sita Site");
  await page.fill("#password", password);
  await page.fill("#confirm", password);
  await page.getByRole("button", { name: /Create account/ }).click();
  await page.waitForURL(/\/site360\/setup/, { timeout: 60000 });
  check(true, "Site360 sign-up signs in and opens /site360/setup");
  const s3Row = (await svc.from("site360_signup_tokens").select("used, used_at, used_by").eq("token", s3Token).single()).data;
  const s3User = (await svc.auth.admin.listUsers({ perPage: 1000 })).data.users.find((u) => u.email === s3Email);
  if (s3User) userIds.push(s3User.id);
  check(s3Row?.used === true && !!s3Row?.used_at && s3Row?.used_by === s3User?.id, "Site360 link marked used with the account");
  check((await post({ token: s3Token, full_name: "x", email: "", password })).status === 404, "TMF360 route does not accept Site360 links");
  const s3Again = await fetch(`${base}/api/v1/site360/signup`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: s3Token, full_name: "x", email: "", password }) });
  check(s3Again.status === 410, "Site360 route refuses a used link");

  // Site360 revoke from /site360/admin
  const s3RevokeToken = randomBytes(24).toString("base64url");
  await svc.from("site360_signup_tokens").insert([{ token: s3RevokeToken, site_name: `E2E S3 Revoke ${run}`, email: `e2e-s3r-${run}@example.test`, expires_at: new Date(Date.now() + 7 * 86_400_000).toISOString(), used: false, created_by: "e2e" }]);
  s3Tokens.push(s3RevokeToken);
  await page.context().clearCookies();
  await page.evaluate(() => localStorage.clear());
  await page.goto(`${base}/site360/admin`, { waitUntil: "networkidle" });
  await page.fill('input[type="email"]', adminEmail);
  await page.fill('input[type="password"]', password);
  await page.getByRole("button", { name: /Sign in/ }).click();
  await page.getByRole("button", { name: "Token History" }).click();
  const s3RowEl = page.locator("tr", { hasText: `E2E S3 Revoke ${run}` });
  await s3RowEl.getByRole("button", { name: "Revoke" }).click();
  await s3RowEl.getByRole("button", { name: "Revoke link" }).click();
  await page.getByText("Link revoked. It no longer works.").waitFor({ timeout: 30000 });
  check(await s3RowEl.getByText("Revoked", { exact: true }).isVisible(), "Site360 admin revokes on the page, row shows Revoked");
  const s3Revoked = (await svc.from("site360_signup_tokens").select("revoked_at, revoked_by").eq("token", s3RevokeToken).single()).data;
  check(!!s3Revoked?.revoked_at && s3Revoked?.revoked_by === adminEmail, "Site360 revoke recorded with time and admin");
  await page.goto(`${base}/site360/signup?token=${s3RevokeToken}`, { waitUntil: "networkidle" });
  check(await page.getByText("This link was cancelled").isVisible(), "revoked Site360 link shows the cancelled screen");
  const adminRow = (await svc.from("admin_users").select("last_login").eq("email", adminEmail).single()).data;
  check(!!adminRow?.last_login, "admin login time is recorded by the database");

  // Demo requests: customers cannot read leads; timestamps come from the database
  const leadEmail = `e2e-lead-${run}@example.test`;
  // Part 43 E: the form posts to the server; the browser can no longer insert leads directly.
  const anonDirect = await anonDb.from("demo_requests").insert([{ full_name: "Lead", email: `x-${leadEmail}`, organisation: "E2E", status: "New" }]);
  check(!!anonDirect.error, "a browser cannot insert a demo request directly");
  const formRes = await fetch(`${base}/api/v1/demo-requests`, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ full_name: "Lead", email: leadEmail, organisation: "E2E", selected_date: "2026-12-01", selected_time: "10:00 AM", status: "New", confirmed_at: "2000-01-01T00:00:00Z" }) });
  check(formRes.status === 201, `public demo form can still submit (${formRes.status})`);
  const lead = (await svc.from("demo_requests").select("id, confirmed_at").eq("email", leadEmail).single()).data;
  if (lead) leadIds.push(lead.id);
  check(lead?.confirmed_at === null, "a confirmed_at sent with the form is ignored");
  check(((await signedIn.from("demo_requests").select("id").eq("email", leadEmail)).data ?? []).length === 0, "a customer account cannot read demo requests");
  const adminDb = createClient(url, anon, { auth: { persistSession: false } });
  await adminDb.auth.signInWithPassword({ email: adminEmail, password });
  await adminDb.from("demo_requests").update({ status: "Confirmed", confirmed_at: "2000-01-01T00:00:00Z", confirmed_by: "forged@example.test" }).eq("id", lead?.id);
  const confirmed = (await svc.from("demo_requests").select("confirmed_at, confirmed_by").eq("id", lead?.id).single()).data;
  check(!!confirmed?.confirmed_at && !confirmed.confirmed_at.startsWith("2000") && confirmed.confirmed_by === adminEmail, "confirming stamps database time and the signed-in admin");

  // Phone width
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${base}/signup?token=${dupToken}`, { waitUntil: "networkidle" });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  check(!overflow, "no sideways scrolling at phone width");
  await page.screenshot({ path: shot("phone"), fullPage: true });

  check(errors.length === 0, `no page errors${errors.length ? `: ${errors.join("; ")}` : ""}`);
} catch (e) {
  failures.push(String(e?.stack || e));
  console.error(e);
} finally {
  await browser?.close();
  // DEV test data only.
  await svc.from("admin_users").delete().eq("email", `e2e-admin-${run}@example.test`);
  for (const id of userIds) {
    await svc.from("user_password_changes").delete().eq("user_id", id);
    await svc.from("signup_tokens").update({ used_by: null }).eq("used_by", id);
    await svc.from("site360_signup_tokens").update({ used_by: null }).eq("used_by", id);
    await svc.auth.admin.deleteUser(id);
  }
  if (tokens.length) await svc.from("signup_tokens").delete().in("token", tokens);
  if (s3Tokens.length) await svc.from("site360_signup_tokens").delete().in("token", s3Tokens);
  if (leadIds.length) await svc.from("demo_requests").delete().in("id", leadIds);
}
console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL PASSED");
process.exit(failures.length ? 1 : 0);
