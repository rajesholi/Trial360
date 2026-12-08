// End-to-end Part 37 — standalone Sign360: a sponsor signs in at /sign360/login, sends a 1572 without a study to an
// investigator who has no Trial360 account (outside signer) and a colleague; the investigator opens the invitation
// link, chooses a password, confirms their identity and signs; the colleague signs; the request completes with no
// TMF360 hand-off. The investigator sees only their own request. DEV only.
// Usage: start `next dev -p 3100` with .env.dev loaded, then: node tests/e2e/part37.mjs
import { createHash, randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { chromium } from "playwright";
import { answerSigningIdentity } from "./signing.mjs";
process.loadEnvFile(".env.dev");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!url.includes("ikjusswwskrkjwxovgza")) throw new Error("not dev");
const svc = createClient(url, process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const BASE = "http://localhost:3100";
const run = randomUUID().slice(0, 8);
fs.mkdirSync("test-screenshots", { recursive: true });
const shot = (n) => `test-screenshots/e2e-part37-${n}.png`;
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
const users = {};
const investigator = { email: `e2e-${run}-pi@example.test`, password: `Pw-${randomUUID()}`, name: "Dr Ines Investigator" };
let browser, orgId;
const pages = [];
const pdfPath = `test-screenshots/e2e-part37-${run}.pdf`;
const title = `Form FDA 1572 - site 104 - ${run}`;

async function samplePdf() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const p = doc.addPage([612, 792]);
  p.drawText("Statement of Investigator (Form FDA 1572)", { x: 72, y: 700, size: 18, font });
  p.drawText(`Site 104 · run ${run}`, { x: 72, y: 672, size: 11, font });
  fs.writeFileSync(pdfPath, await doc.save());
}

async function page() {
  const pg = await (await browser.newContext({ viewport: { width: 1440, height: 950 } })).newPage();
  pages.push(pg);
  pg.errors = [];
  pg.on("pageerror", (e) => pg.errors.push(e.message));
  pg.on("dialog", (d) => { pg.errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });
  return pg;
}

async function login(pg, email, password) {
  await pg.goto(`${BASE}/sign360/login`, { waitUntil: "networkidle", timeout: 120000 });
  await pg.getByLabel("E-mail").fill(email);
  await pg.getByLabel("Password", { exact: true }).fill(password);
  await pg.getByRole("button", { name: "Sign in", exact: true }).click();
  await pg.getByRole("tab", { name: /Waiting for me/ }).waitFor({ timeout: 90000 });
}

async function signOpen(pg, password) {
  await pg.getByRole("button", { name: "Sign", exact: true }).click();
  const dlg = pg.getByRole("dialog", { name: "Sign this document" });
  await dlg.getByLabel("Your password").fill(password);
  await dlg.getByRole("button", { name: "Sign", exact: true }).click();
  await dlg.waitFor({ state: "detached", timeout: 90000 });
}

try {
  const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-${run} Sponsor`, type: "Sponsor" }]).select("id").single(), "org").data.id;
  for (const [label, role, name] of [["lead", "TMF Lead", "Lee Lead"], ["monitor", "Sponsor Admin", "Mo Monitor"]]) {
    const email = `e2e-${run}-${label}@example.test`, password = `Pw-${randomUUID()}`;
    const id = must(await svc.auth.admin.createUser({ email, password, email_confirm: true }), "user").data.user.id;
    must(await svc.from("user_roles").insert([{ user_id: id, org_id: orgId, role, email, full_name: name, is_active: true }]), "role");
    users[label] = { id, email, password, name };
  }
  await samplePdf();
  browser = await chromium.launch({ channel: "chrome" });

  // 1. Unsigned-in visitors go to the sign-in page.
  const anon = await page();
  await anon.goto(`${BASE}/sign360`, { waitUntil: "networkidle", timeout: 120000 });
  await anon.waitForURL(/\/sign360\/login\?next=%2Fsign360/, { timeout: 30000 });
  check(true, "signed-out visitor is sent to /sign360/login");

  // 2. Sponsor sends without a study to an outside investigator (first) and a colleague (second).
  const lead = await page();
  await login(lead, users.lead.email, users.lead.password);
  check(await lead.getByText(`e2e-${run} Sponsor`).count() > 0, "header shows the sender's organisation");
  await lead.getByRole("button", { name: /New signature request/ }).click();
  await lead.getByLabel("PDF to sign").setInputFiles(pdfPath);
  await lead.getByText("Page 1", { exact: true }).waitFor({ timeout: 60000 });
  check(await lead.getByLabel(/TMF artifact number/).count() === 0, "no artifact number without a study");
  await lead.getByLabel("Title").fill(title);
  await lead.getByRole("button", { name: "+ Add someone outside your organisation" }).click();
  await lead.getByLabel("Full name").fill(investigator.name);
  await lead.getByLabel("E-mail address").fill(investigator.email);
  await lead.getByLabel("How do you know this is the right person?").fill("Principal investigator of site 104 per the site selection letter");
  await lead.getByRole("button", { name: "Add signer", exact: true }).click();
  await lead.getByLabel(`Meaning of ${investigator.name}'s signature`).fill("I am the investigator named on this form");
  await lead.locator("canvas").first().click({ position: { x: 160, y: 600 } });
  await lead.getByLabel("Add a signer").selectOption({ label: `${users.monitor.name} · Sponsor Admin` });
  await lead.getByLabel(`Signing order of ${users.monitor.name}`).fill("2");
  await lead.getByLabel(`Meaning of ${users.monitor.name}'s signature`).fill("Accepted for the sponsor");
  check(await lead.getByText("will see this request, its signers and its event log").count() > 0, "sender is told what the outside signer will see");
  await lead.screenshot({ path: shot("1-new"), fullPage: true });
  await lead.getByRole("button", { name: "Send for signature" }).click();
  await lead.getByText("Source SHA-256").waitFor({ timeout: 90000 });
  check(/\/sign360\/r\/[0-9a-f-]{36}$/.test(lead.url()), "address bar shows the request link");
  check(await lead.getByText("Outside organisation").count() > 0, "outside signer is labelled in the request");
  await lead.screenshot({ path: shot("2-sent"), fullPage: true });

  // 3. The invitation link (the e-mailed token is only stored hashed; the test issues its own link the same way).
  const { data: req } = await svc.from("sign_requests").select("id").eq("org_id", orgId).single();
  const { data: piId } = await svc.rpc("sign360_user_by_email", { p_email: investigator.email });
  const { data: realInv } = await svc.from("sign_invitations").select("id").eq("user_id", piId);
  check(realInv?.length === 1, "an invitation was created for the investigator");
  const token = randomBytes(32).toString("base64url");
  must(await svc.from("sign_invitations").insert([{ user_id: piId, request_id: req.id, token_hash: createHash("sha256").update(token).digest("hex") }]), "invitation");

  const pi = await page();
  await answerSigningIdentity(pi, investigator.email, investigator.password);
  await pi.goto(`${BASE}/sign360/invite#t=${token}`, { waitUntil: "networkidle", timeout: 120000 });
  await pi.getByLabel("Password", { exact: true }).fill(investigator.password);
  await pi.getByLabel("Confirm password").fill(investigator.password);
  await pi.screenshot({ path: shot("3-invite"), fullPage: true });
  await pi.getByRole("button", { name: "Choose password and continue" }).click();
  await pi.waitForURL(new RegExp(`/sign360/r/${req.id}$`), { timeout: 90000 });
  await pi.getByText("Source SHA-256").waitFor({ timeout: 60000 });
  check(await pi.getByText("Invited signer").count() > 0, "investigator has no organisation (shown as invited signer)");
  check(await pi.getByRole("button", { name: /New signature request/ }).count() === 0, "investigator cannot send");

  // 4. Investigator signs (identity dialog with the statement, then password).
  await signOpen(pi, investigator.password);
  await pi.getByText("Signed. The next signers have been notified.").waitFor({ timeout: 60000 });
  check(true, "investigator signed through the identity dialog and password");
  await pi.getByRole("button", { name: "← All signature requests" }).click();
  await pi.getByRole("tab", { name: "All I can see" }).click();
  await pi.waitForTimeout(1500);
  check(await pi.locator("tbody tr").count() === 1, "investigator sees only the request they were asked to sign");
  await pi.screenshot({ path: shot("4-pi-list"), fullPage: true });

  // 5. Colleague signs; the request completes without a TMF360 hand-off.
  const monitor = await page();
  await answerSigningIdentity(monitor, users.monitor.email, users.monitor.password);
  await login(monitor, users.monitor.email, users.monitor.password);
  await monitor.getByRole("tab", { name: "Waiting for me (1)" }).click();
  await monitor.getByText(title).click();
  await signOpen(monitor, users.monitor.password);
  await monitor.getByText("Every signer has signed. The signed copy is ready.").waitFor({ timeout: 90000 });
  check(await monitor.getByRole("button", { name: /Signed copy/ }).count() === 1, "signed copy is offered");
  await monitor.screenshot({ path: shot("5-completed"), fullPage: true });

  const { data: done } = await svc.from("sign_requests").select("status, handoff, intake_item_id, final_path").eq("id", req.id).single();
  check(done.status === "completed" && done.handoff === "none" && !done.intake_item_id && done.final_path.startsWith(`${orgId}/sign360/signed/`), "completed, kept in Sign360, no TMF360 hand-off");
  const { data: ev } = await svc.from("sign_events").select("event").eq("request_id", req.id).order("sequence_no");
  check(ev.map((e) => e.event).join(",") === "created,sent,invited,accepted,signed,signed,completed", `event log (${ev.map((e) => e.event).join(",")})`);

  for (const [label, p] of [["anon", anon], ["lead", lead], ["pi", pi], ["monitor", monitor]]) check(p.errors.length === 0, `no page errors for ${label}${p.errors.length ? `: ${p.errors.join(" | ")}` : ""}`);
} catch (e) {
  failures.push(e.message);
  console.error("ERROR", e);
  for (const [i, p] of pages.entries()) { await p.screenshot({ path: shot(`fail-${i}`), fullPage: true }).catch(() => {}); console.error(`page ${i}: ${p.url()} errors: ${p.errors.join(" | ")}`); }
} finally {
  await browser?.close();
  if (orgId) {
    const { data: reqs } = await svc.from("sign_requests").select("id, source_path, final_path").eq("org_id", orgId);
    const files = (reqs ?? []).flatMap((x) => [x.source_path, x.final_path]).filter(Boolean);
    if (files.length) await svc.storage.from("Documents").remove(files);
    if (reqs?.length) await svc.from("sign_invitations").delete().in("request_id", reqs.map((r) => r.id));
    for (const t of ["sign_events", "sign_fields", "sign_signers", "sign_requests", "user_notifications", "user_roles"]) await svc.from(t).delete().eq("org_id", orgId);
    const { data: piId } = await svc.rpc("sign360_user_by_email", { p_email: investigator.email });
    for (const id of [...Object.values(users).map((u) => u.id), piId].filter(Boolean)) await svc.auth.admin.deleteUser(id);
    await svc.from("organizations").delete().eq("id", orgId);
  }
  fs.rmSync(pdfPath, { force: true });
  console.log(failures.length ? `\n${failures.length} FAILED:\n- ${failures.join("\n- ")}` : "\nALL PASSED");
  process.exit(failures.length ? 1 : 0);
}
