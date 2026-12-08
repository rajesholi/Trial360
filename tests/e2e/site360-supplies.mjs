// Part 62a: in a real browser (DEV Supabase only), a Site360 coordinator adds a supply item, records a receipt and a
// dispensing, can't dispense more than is on hand, needs a reason for a correction, sees the ledger and running balance,
// and finds the entries in the study Audit Trail (Source Site360). An Auditor can view but not record.
// Usage: node tests/e2e/site360-supplies.mjs   (starts its own `next dev` on port 3100 with .env.dev)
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
const shot = (p, n) => p.screenshot({ path: `test-screenshots/e2e-p62a-${n}.png`, fullPage: true });
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
const coord = { email: `e2e-p62a-c-${run}@example.test`, password: `Pw-${randomUUID()}` };
const aud = { email: `e2e-p62a-a-${run}@example.test`, password: `Pw-${randomUUID()}` };
const PRODUCT = `Study drug 10 mg ${run}`;
const LOT = `L-${run}`;
let orgId, siteId, studyId, participantId, server, browser;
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
async function makeUser(u, role, name) {
  u.id = must(await svc.auth.admin.createUser({ email: u.email, password: u.password, email_confirm: true }), "user").data.user.id;
  userIds.push(u.id);
  must(await svc.from("user_roles").insert([{ user_id: u.id, org_id: orgId, role, email: u.email, full_name: name, is_active: true }]), "role");
}
async function signIn(page, u) {
  await page.goto(`${BASE}/site360/login`, { waitUntil: "networkidle", timeout: 180000 });
  await page.fill('input[type="email"]', u.email);
  await page.fill('input[type="password"]', u.password);
  await page.getByRole("button", { name: /sign in/i }).first().click();
  await page.waitForURL(/\/site360(\/)?$/, { timeout: 60000 }).catch(() => {});
}
async function openSupplies(page) {
  await page.goto(`${BASE}/site360/studies/${studyId}/supplies`, { waitUntil: "networkidle", timeout: 120000 });
  await page.getByRole("heading", { name: "IP & Supplies" }).waitFor({ timeout: 90000 });
}
const onHand = async (page) => (await page.locator("tr", { hasText: PRODUCT }).first().locator("td").nth(4).innerText()).trim();

try {
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-p62a-${run}`, type: "Site" }]).select("id").single(), "org").data.id;
  await makeUser(coord, "Site Coordinator", "Casey Coord");
  await makeUser(aud, "Auditor", "Alex Auditor");
  studyId = must(await svc.from("studies").insert([{ org_id: orgId, user_id: coord.id, study_id: `P62A-${run}`, status: "Active", protocol: "P62A E2E", phase: "Phase II", sponsor: "E2E" }]).select("id").single(), "study").data.id;
  siteId = must(await svc.from("sites").insert([{ org_id: orgId, site_name: `E2E Site ${run}`, site_code: "101", pi_name: "Dr Pat Lee", status: "Active" }]).select("id").single(), "site").data.id;
  must(await svc.from("site_studies").insert([{ site_id: siteId, study_id: studyId, org_id: orgId, status: "Active" }]), "site study");
  participantId = must(await svc.from("participants").insert([{ org_id: orgId, study_id: studyId, site_id: siteId, participant_code: `P-${run}`,
    full_name: "Pat Participant", email: `e2e-p62a-p-${run}@example.test`, status: "enrolled" }]).select("id").single(), "participant").data.id;

  await startServer();
  browser = await chromium.launch({ channel: "chrome" });
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });

  // 1. Coordinator: empty state, add an item.
  await signIn(page, coord);
  await openSupplies(page);
  check(await page.getByText("No items yet. Add the study product and lot").isVisible(), "empty state explains the first step");
  await page.getByRole("button", { name: "Add item" }).click();
  let dlg = page.getByRole("dialog", { name: "Add a supply item" });
  await dlg.waitFor();
  check(await dlg.getByRole("button", { name: "Add item" }).isDisabled(), "Add item disabled until a product is entered");
  await dlg.locator("#ip-name").fill(PRODUCT);
  await dlg.locator("#ip-lot").fill(LOT);
  await dlg.locator("#ip-storage").fill("2 to 8 °C");
  await dlg.locator("#ip-unit").fill("tablets");
  check(await dlg.getByText("What happens next:").isVisible(), "add dialog shows What happens next");
  await dlg.getByRole("button", { name: "Add item" }).click();
  await dlg.waitFor({ state: "detached", timeout: 30000 });
  await page.locator("tr", { hasText: PRODUCT }).first().waitFor({ timeout: 30000 });
  check((await onHand(page)).startsWith("0"), "new item starts at 0 on hand");
  await shot(page, "1-added");

  // 2. Receive 100.
  const recordBtn = page.getByRole("button", { name: `Record for ${PRODUCT} lot ${LOT}` });
  await recordBtn.click();
  dlg = page.getByRole("dialog", { name: `Record for ${PRODUCT}` });
  await dlg.waitFor();
  await dlg.locator("#tx-qty").fill("100");
  await dlg.locator("#tx-notes").fill("Shipment SH-1");
  check(await dlg.getByText("the balance becomes 100 tablets").isVisible(), "dialog previews the new balance (100)");
  await dlg.getByRole("button", { name: "Record received" }).click();
  await dlg.waitFor({ state: "detached", timeout: 30000 });
  await page.getByRole("status").filter({ hasText: "Received recorded" }).waitFor({ timeout: 30000 });
  check((await onHand(page)).startsWith("100"), "balance is 100 after the receipt");

  // 3. Dispense: participant required, can't exceed what is on hand, then dispense 3.
  await recordBtn.click();
  await dlg.waitFor();
  await dlg.locator("#tx-type").selectOption("Dispensed");
  await dlg.locator("#tx-qty").fill("150");
  check(await dlg.getByRole("button", { name: "Record dispensed" }).isDisabled(), "dispensing is blocked without a participant / above stock");
  await dlg.locator("#tx-p").selectOption({ label: `P-${run}` });
  check(await dlg.getByText("That is more than the 100 tablets on hand.").isVisible(), "over-dispensing explains why it is blocked");
  check(await dlg.getByRole("button", { name: "Record dispensed" }).isDisabled(), "over-dispensing button stays disabled");
  await dlg.locator("#tx-qty").fill("3");
  check(await dlg.getByRole("button", { name: "Record dispensed" }).isEnabled(), "dispensing 3 to a participant is allowed");
  await shot(page, "2-dispense-dialog");
  await dlg.getByRole("button", { name: "Record dispensed" }).click();
  await dlg.waitFor({ state: "detached", timeout: 30000 });
  await page.getByRole("status").filter({ hasText: "Dispensed recorded" }).waitFor({ timeout: 30000 });
  check((await onHand(page)).startsWith("97"), "balance is 97 after dispensing 3");

  // 4. Correction needs a reason.
  await recordBtn.click();
  await dlg.waitFor();
  await dlg.locator("#tx-type").selectOption("Correction");
  await dlg.locator("#tx-qty").fill("-1");
  check(await dlg.getByRole("button", { name: "Record correction" }).isDisabled(), "correction disabled without a reason");
  await dlg.locator("#tx-reason").fill("Count after inventory check");
  await dlg.getByRole("button", { name: "Record correction" }).click();
  await dlg.waitFor({ state: "detached", timeout: 30000 });
  await page.getByRole("status").filter({ hasText: "Correction recorded" }).waitFor({ timeout: 30000 });
  check((await onHand(page)).startsWith("96"), "balance is 96 after a -1 correction");

  // 5. Ledger shows three entries with participant and reason.
  await page.getByRole("button", { name: `Ledger for ${PRODUCT} lot ${LOT}` }).click();
  const ledger = page.getByRole("table", { name: `Ledger for ${PRODUCT}` });
  await ledger.waitFor({ timeout: 30000 });
  const rows = ledger.locator("tbody tr");
  check(await rows.count() === 3, "ledger has 3 entries");
  const dispRow = rows.filter({ hasText: "Dispensed" });
  check((await dispRow.innerText()).includes(`P-${run}`) && (await dispRow.innerText()).includes("97"), "dispensing row shows the participant and balance 97");
  check((await rows.filter({ hasText: "Correction" }).innerText()).includes("Reason: Count after inventory check"), "correction row shows the reason");
  await shot(page, "3-ledger");

  // 6. Study Audit Trail shows the Site360 entries.
  await page.locator("aside").getByRole("button", { name: "Audit Trail" }).click();
  await page.getByText("Audit Trail", { exact: true }).first().waitFor({ timeout: 30000 });
  const auditRows = page.locator("tr", { hasText: "Site360" });
  await auditRows.first().waitFor({ timeout: 30000 });
  check(await page.locator("tr", { hasText: "Supply received" }).count() === 1, "audit trail lists the receipt");
  check(await page.locator("tr", { hasText: "Supply dispensed" }).count() === 1, "audit trail lists the dispensing");
  check(await page.locator("tr", { hasText: "Reason: Count after inventory check" }).count() >= 1, "audit trail shows the correction reason");
  check((await auditRows.first().innerText()).includes(coord.email), "audit entries show who did it");
  await shot(page, "4-audit");

  // 7. Database: the ledger rows carry the server's time and the coordinator.
  const txns = must(await svc.from("ip_transactions").select("txn_type, quantity, balance_after, recorded_by, recorded_at").eq("study_id", studyId).order("recorded_at"), "txns").data;
  check(txns.map((t) => `${t.txn_type}:${Number(t.quantity)}:${Number(t.balance_after)}`).join(",") === "Received:100:100,Dispensed:-3:97,Correction:-1:96",
    "ledger rows in the database match (100, -3, -1)");
  check(txns.every((t) => t.recorded_by === coord.id && Math.abs(Date.now() - new Date(t.recorded_at).getTime()) < 600000), "ledger rows record the coordinator and server time");

  // 8. Auditor: can view, can't record.
  await page.context().clearCookies();
  await page.evaluate(() => localStorage.clear());
  await signIn(page, aud);
  await openSupplies(page);
  await page.locator("tr", { hasText: PRODUCT }).first().waitFor({ timeout: 30000 });
  check(await page.getByText("Your role can view the accountability log but not record changes.").isVisible(), "auditor is told the log is view-only");
  check(await page.getByRole("button", { name: "Add item" }).count() === 0 && await page.getByRole("button", { name: `Record for ${PRODUCT} lot ${LOT}` }).count() === 0, "auditor has no Add or Record buttons");
  check((await onHand(page)).startsWith("96"), "auditor sees the same balance (96)");
  await shot(page, "5-auditor");

  check(errors.length === 0, `no page errors${errors.length ? `: ${errors.join(" | ")}` : ""}`);
} catch (e) {
  console.error("E2E aborted:", e);
  failures.push(String(e?.message ?? e));
} finally {
  if (browser) await browser.close();
  // Ledger and Site360 audit rows are append-only and stay on DEV as test evidence (same as the integration test).
  if (studyId) await svc.from("ip_inventory").delete().eq("study_id", studyId);
  if (participantId) await svc.from("participants").delete().eq("id", participantId);
  if (siteId) { await svc.from("site_studies").delete().eq("site_id", siteId); await svc.from("sites").delete().eq("id", siteId); }
  if (studyId) await svc.from("studies").delete().eq("id", studyId);
  if (orgId) await svc.from("user_roles").delete().eq("org_id", orgId);
  for (const id of userIds) await svc.auth.admin.deleteUser(id);
  if (orgId) await svc.from("organizations").delete().eq("id", orgId);
  if (server) { if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(server.pid), "/T", "/F"], { shell: true }); else server.kill(); }
  console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL PASSED");
  process.exit(failures.length ? 1 : 0);
}
