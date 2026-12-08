// Part 35 e2e: leadership users and study users (docs/part35-plan.md D158–D165). Real browser, local app, DEV only.
// Usage: node tests/e2e/part35.mjs   (starts `next dev` itself with e-mail off, so invitations show their link; needs .env.dev)
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";

const root = path.resolve(import.meta.dirname, "../..");
process.loadEnvFile(path.join(root, ".env.dev"));
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!URL_?.includes("ikjusswwskrkjwxovgza")) throw new Error("Refusing: not the dev project");
const admin = createClient(URL_, process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const PORT = 3135;
const BASE = `http://localhost:${PORT}`;
const OUT = path.join(root, "test-screenshots", "e2e");
fs.mkdirSync(OUT, { recursive: true });
const run = Math.random().toString(16).slice(2, 8);
const results = [];
const check = (name, ok, note = "") => { results.push({ name, ok, note }); console.log(ok ? "PASS" : "FAIL", name, note); };

let orgId, adminUser, s1, s2, server;
const adminEmail = `e2e-p35a-${run}@example.test`, adminPw = `E2e-${run}-Pass!`;
const newEmail = `e2e-p35new-${run}@example.test`, newPw = `New-${run}-Pass!`;

async function setup() {
  const { data: org } = await admin.from("organizations").insert([{ name: `test-${run}-p35` }]).select("id").single();
  orgId = org.id;
  const { data: u, error } = await admin.auth.admin.createUser({ email: adminEmail, password: adminPw, email_confirm: true });
  if (error) throw error;
  adminUser = u.user.id;
  await admin.from("organizations").update({ created_by: adminUser }).eq("id", orgId);
  await admin.from("user_roles").insert([{ user_id: adminUser, org_id: orgId, email: adminEmail, role: "System Administrator", is_active: true, full_name: "Ada Admin" }]);
  for (const code of ["P35S1", "P35S2"]) {
    const { data: st, error: sErr } = await admin.from("studies").insert([{ org_id: orgId, user_id: adminUser, study_id: `${code}-${run}`, protocol: "E2E", phase: "Phase II", status: "Active", sponsor: "E2E" }]).select("id, study_id").single();
    if (sErr) throw sErr;
    if (code === "P35S1") s1 = st; else s2 = st;
  }
}
async function cleanup() {
  const { data: roles } = await admin.from("user_roles").select("user_id").eq("org_id", orgId);
  await admin.from("study_members").delete().eq("org_id", orgId);
  await admin.from("user_invitations").delete().eq("org_id", orgId);
  await admin.from("tmf_config").delete().eq("org_id", orgId);
  await admin.from("studies").delete().eq("org_id", orgId);
  await admin.from("user_roles").delete().eq("org_id", orgId);
  for (const r of roles ?? []) await admin.auth.admin.deleteUser(r.user_id);
  await admin.from("organizations").delete().eq("id", orgId);
}
function startServer() {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, SUPABASE_SERVICE_ROLE_KEY: process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, PORT: String(PORT), RESEND_API_KEY: "" };
    server = spawn("npx", ["next", "dev", "-p", String(PORT)], { cwd: root, env, shell: true });
    const timer = setTimeout(() => reject(new Error("server start timeout")), 180000);
    server.stdout.on("data", (d) => { if (/Ready|ready in|Local:/i.test(String(d))) { clearTimeout(timer); resolve(); } });
    server.stderr.on("data", (d) => process.stderr.write(String(d).slice(0, 300)));
  });
}
async function signIn(page, email, password, url = `${BASE}/platform`) {
  await page.goto(url, { waitUntil: "networkidle", timeout: 180000 });
  await page.waitForSelector('input[type="password"]', { timeout: 180000 });
  await page.fill('input[type="email"], input[placeholder*="organisation"]', email);
  await page.fill('input[type="password"]', password);
  await page.getByRole("button", { name: /log in/i }).click();
  await page.waitForTimeout(6000);
}
const path_ = (page) => { const u = new URL(page.url()); return u.pathname + u.search; };
const side = (page) => page.locator("aside").first();

try {
  await setup();
  await startServer();
  const browser = await chromium.launch({ channel: "chrome" });
  const errors = [];
  const newPage = async () => {
    const p = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    p.on("pageerror", (e) => errors.push(e.message));
    return p;
  };

  // Admin: platform invite form offers leadership roles only (D159).
  const a = await newPage();
  await signIn(a, adminEmail, adminPw);
  await side(a).locator("button").filter({ hasText: /^\s*User management\s*$/ }).click();
  await a.waitForTimeout(3000);
  await a.getByRole("button", { name: /Add User/ }).click();
  const opts = await a.locator("select").last().locator("option").allTextContents();
  check("platform invite offers leadership roles only", JSON.stringify(opts) === JSON.stringify(["System Administrator", "Sponsor Admin", "TMF Lead", "Super User"]), opts.join(", "));
  await a.screenshot({ path: `${OUT}/p35-1-platform-invite.png` });
  await a.getByRole("button", { name: "Cancel" }).click();

  // Admin: invite a new person to study 1 from the study (D160).
  await a.getByRole("button", { name: "All studies" }).click().catch(() => {});
  await side(a).locator("button").filter({ hasText: /^\s*Studies\s*$/ }).click();
  await a.getByRole("button", { name: `Open study ${s1.study_id}` }).click();
  await a.waitForTimeout(2500);
  await side(a).locator("button").filter({ hasText: /^\s*Access\s*$/ }).click();
  await a.getByRole("button", { name: /Invite to this study/ }).waitFor({ timeout: 60000 });
  await a.getByText("Leadership: access to all studies").waitFor({ timeout: 30000 }).catch(() => {});
  await a.screenshot({ path: `${OUT}/p35-1b-members.png` });
  check("Study members lists leadership read-only", /Leadership: access to all studies/.test(await a.locator("main").innerText()) && /Ada Admin · System Administrator/.test(await a.locator("main").innerText()));
  await a.getByRole("button", { name: /Invite to this study/ }).click();
  const roleOpts = await a.getByLabel("Role").locator("option").allTextContents();
  check("study invite offers study roles only", !roleOpts.includes("TMF Lead") && !roleOpts.includes("System Administrator") && roleOpts.includes("CRA"), roleOpts.join(", "));
  await a.getByLabel("Email").fill(newEmail);
  await a.getByLabel("Full name").fill("Stella Study");
  await a.getByLabel("Role").selectOption("CRA");
  await a.screenshot({ path: `${OUT}/p35-2-study-invite.png` });
  await a.getByRole("button", { name: "Invite", exact: true }).click();
  const linkBox = a.getByLabel("Invitation link");
  await linkBox.waitFor({ timeout: 30000 });
  const link = await linkBox.inputValue();
  check("study invitation gives a single-use link", /\/platform\/invite\?token=/.test(link));
  await a.getByRole("button", { name: "Done" }).click();
  await a.waitForTimeout(2000);
  check("pending invitation is listed on the study", /Invited/.test(await a.locator("main").innerText()) && (await a.locator("main").innerText()).includes(newEmail));

  // New user accepts, signs in and lands in study 1 only (D154 + D160).
  const n = await newPage();
  await n.goto(link.replace(/^https?:\/\/[^/]+/, BASE), { waitUntil: "networkidle", timeout: 180000 });
  await n.getByPlaceholder("New password (at least 8 characters)").fill(newPw);
  await n.getByPlaceholder("Confirm password").fill(newPw);
  await n.getByRole("button", { name: "Create account" }).click();
  await n.getByText("Your account is ready.").waitFor({ timeout: 60000 });
  await signIn(n, newEmail, newPw);
  check("study user lands straight in their study", path_(n) === `/platform/studies/${s1.id}/dashboard`, path_(n));
  check("header names the study user's study", (await n.getByLabel("Current study").innerText()) === s1.study_id);
  await n.screenshot({ path: `${OUT}/p35-3-study-user.png` });
  await n.goto(`${BASE}/platform/studies/${s2.id}/dashboard`, { waitUntil: "networkidle" });
  await n.waitForTimeout(6000);
  check("study user cannot open another study", path_(n) === "/platform" && /do not have access/.test(await n.locator("main").innerText()), path_(n));

  // Admin: the Access column shows what each person sees (D165).
  await a.getByRole("button", { name: "All studies" }).click();
  await side(a).locator("button").filter({ hasText: /^\s*User management\s*$/ }).click();
  await a.waitForTimeout(4000);
  const rowNew = a.locator("tbody tr").filter({ hasText: newEmail });
  const rowAdmin = a.locator("tbody tr").filter({ hasText: adminEmail });
  check("Access column: study user shows their study, leadership shows All studies", (await rowNew.innerText()).includes(s1.study_id) && /All studies/.test(await rowAdmin.innerText()));
  await a.screenshot({ path: `${OUT}/p35-4-access-column.png` });

  // Admin removes the study user from study 1 with a reason; they see the no-access message (D162, D165).
  await side(a).locator("button").filter({ hasText: /^\s*Studies\s*$/ }).click();
  await a.getByRole("button", { name: `Open study ${s1.study_id}` }).click();
  await a.waitForTimeout(2500);
  await side(a).locator("button").filter({ hasText: /^\s*Access\s*$/ }).click();
  await a.getByRole("button", { name: "Remove from study" }).first().waitFor({ timeout: 60000 });
  await a.getByRole("button", { name: "Remove from study" }).first().click();
  await a.getByLabel("Reason").fill("Left the project");
  await a.getByRole("dialog").getByRole("button", { name: "Remove from study" }).click();
  await a.getByText(`${newEmail} removed from ${s1.study_id}.`).waitFor({ timeout: 30000 });
  await a.getByText("Left the project").waitFor({ timeout: 20000 }).catch(() => {});
  check("removal shows as Removed with the reason", /Removed/.test(await a.locator("main").innerText()) && /Left the project/.test(await a.locator("main").innerText()));
  const { data: audit } = await admin.from("audit_trail").select("action").eq("org_id", orgId);
  check("invite and removal are audited", (audit ?? []).some((x) => x.action === "User invited") && (audit ?? []).some((x) => /revoked|removed|deactivated/i.test(x.action)), (audit ?? []).map((x) => x.action).join(" | "));
  await n.goto(`${BASE}/platform`, { waitUntil: "networkidle" });
  await n.waitForTimeout(6000);
  check("removed study user sees the no-access message", /don't have access to any study yet/.test(await n.locator("main").innerText()));
  await n.screenshot({ path: `${OUT}/p35-5-no-access.png` });

  const realErrors = errors.filter((e) => !/favicon|Download the React DevTools|hydrat/i.test(e));
  check("no page errors", realErrors.length === 0, realErrors.slice(0, 3).join(" | "));
  await browser.close();
} catch (e) {
  check("run completed", false, e.message);
} finally {
  await cleanup().catch((e) => console.error("cleanup failed", e.message));
  if (server) {
    if (process.platform === "win32") spawnSync("taskkill", ["/PID", String(server.pid), "/T", "/F"]);
    else { try { process.kill(-server.pid); } catch { server.kill(); } }
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  process.exit(failed.length ? 1 : 0);
}
