// End-to-end Part 36a — Sign360: the sender uploads a 2-page PDF, adds two signers in order and places their signature
// fields on page 2; the first signer signs (identity dialog + password), then the second; the request completes, the
// signed copy is in Document Intake and the event log is intact. DEV only.
// Usage: start `next dev -p 3100` with .env.dev loaded, then: node tests/e2e/part36.mjs
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { chromium } from "playwright";
import { openPanel } from "./lib/nav.mjs";
import { answerSigningIdentity } from "./signing.mjs";
process.loadEnvFile(".env.dev");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!url.includes("ikjusswwskrkjwxovgza")) throw new Error("not dev");
const svc = createClient(url, process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const run = randomUUID().slice(0, 8);
const studyCode = `E36-${run}`;
fs.mkdirSync("test-screenshots", { recursive: true });
const shot = (n) => `test-screenshots/e2e-part36-${n}.png`;
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
const users = {};
let browser, orgId, studyId;
const pdfPath = `test-screenshots/e2e-part36-${run}.pdf`;

async function samplePdf() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const [i, text] of ["Protocol EXP-301 Amendment 2", "Investigator signature page"].entries()) {
    const p = doc.addPage([612, 792]);
    p.drawText(text, { x: 72, y: 700, size: 20, font });
    p.drawText(`Page ${i + 1} of 2 · run ${run}`, { x: 72, y: 670, size: 11, font });
  }
  fs.writeFileSync(pdfPath, await doc.save());
}

async function login(label) {
  const page = await (await browser.newContext({ viewport: { width: 1500, height: 1000 } })).newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  page.on("dialog", (d) => { page.errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });
  await page.goto("http://localhost:3100/platform", { waitUntil: "networkidle", timeout: 120000 });
  await page.fill('input[type="email"]', users[label].email);
  await page.fill('input[type="password"]', users[label].password);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.getByRole("button", { name: "TMF Navigator" }).waitFor({ timeout: 60000 });
  await answerSigningIdentity(page, users[label].email, users[label].password);
  return page;
}

/** Signs the open request through the Sign modal. */
async function signOpenRequest(page, label) {
  await page.getByRole("button", { name: "Sign", exact: true }).click();
  const dlg = page.getByRole("dialog", { name: "Sign this document" });
  await dlg.getByLabel("Your password").fill(users[label].password);
  await dlg.getByRole("button", { name: "Sign", exact: true }).click();
  await dlg.waitFor({ state: "detached", timeout: 60000 });
}

try {
  const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-${run}`, type: "Sponsor" }]).select("id").single(), "org").data.id;
  for (const [label, role, name] of [["lead", "TMF Lead", "Lee Lead"], ["pi", "TMF Lead", "Dr Pat Investigator"], ["qa", "Sponsor Admin", "Quinn Quality"]]) {
    const email = `e2e-${run}-${label}@example.test`, password = `Pw-${randomUUID()}`;
    const id = must(await svc.auth.admin.createUser({ email, password, email_confirm: true }), "user").data.user.id;
    must(await svc.from("user_roles").insert([{ user_id: id, org_id: orgId, role, email, full_name: name, is_active: true }]), "role");
    users[label] = { id, email, password, name };
  }
  studyId = must(await svc.from("studies").insert([{ org_id: orgId, user_id: users.lead.id, study_id: studyCode, status: "Startup", protocol: "E2E", phase: "III", sponsor: "E2E" }]).select("id").single(), "study").data.id;
  await samplePdf();

  browser = await chromium.launch({ channel: "chrome" });

  // 1. Sender: new request with two signers in order, fields placed on page 2.
  const lead = await login("lead");
  await openPanel(lead, "Sign360");
  await lead.getByText("Nothing is waiting for your signature").waitFor({ timeout: 60000 });
  await lead.getByRole("button", { name: /New signature request/ }).click();
  await lead.getByLabel("PDF to sign").setInputFiles(pdfPath);
  await lead.getByText("Page 2", { exact: true }).waitFor({ timeout: 60000 });
  await lead.getByLabel("Title").fill(`Protocol signature page ${run}`);
  await lead.getByLabel(/TMF artifact number/).fill("02.01.01");
  await lead.getByLabel("Add a signer").selectOption({ label: `${users.pi.name} · TMF Lead` });
  await lead.getByLabel(`Meaning of ${users.pi.name}'s signature`).fill("I approve this protocol amendment");
  const page2 = lead.locator("canvas").nth(1);
  await page2.click({ position: { x: 150, y: 600 } });
  await lead.getByLabel("Add a signer").selectOption({ label: `${users.qa.name} · Sponsor Admin` });
  await lead.locator("input[type=number]").nth(1).fill("2");
  await lead.getByLabel(`Meaning of ${users.qa.name}'s signature`).fill("Reviewed for the sponsor");
  await page2.click({ position: { x: 420, y: 600 } });
  check(await lead.getByRole("button", { name: /Signature · / }).count() === 2, "two signature fields placed on page 2");
  await lead.screenshot({ path: shot("1-new"), fullPage: true });
  await lead.getByRole("button", { name: "Send for signature" }).click();
  await lead.getByText("Source SHA-256").waitFor({ timeout: 60000 });
  check(await lead.getByText("In progress", { exact: true }).count() > 0, "request is in progress after the integrity check");
  check(await lead.getByRole("button", { name: "Sign", exact: true }).count() === 0, "the sender is not a signer and sees no Sign button");
  await lead.screenshot({ path: shot("2-sent"), fullPage: true });

  // 2. Second signer cannot sign before the first.
  const qa = await login("qa");
  await openPanel(qa, "Sign360");
  await qa.getByRole("tab", { name: "All I can see" }).click();
  await qa.getByText(`Protocol signature page ${run}`).click();
  await qa.getByText("Earlier signers sign first").waitFor({ timeout: 30000 });
  check(await qa.getByRole("button", { name: "Sign", exact: true }).count() === 0, "second signer waits for the first (signing order)");

  // 3. First signer: waiting list, identity dialog (first signature of the session) + password.
  const pi = await login("pi");
  await openPanel(pi, "Sign360");
  await pi.getByRole("tab", { name: "Waiting for me (1)" }).waitFor({ timeout: 30000 });
  await pi.getByText(`Protocol signature page ${run}`).click();
  await signOpenRequest(pi, "pi");
  await pi.getByText("Signed. The next signers have been notified.").waitFor({ timeout: 60000 });
  check(true, "first signer signed through the identity dialog and password");
  await pi.screenshot({ path: shot("3-first-signed"), fullPage: true });

  // 4. Second signer signs; the request completes and the signed copy is made.
  await qa.getByRole("button", { name: "← All signature requests" }).click();
  await qa.getByRole("tab", { name: "Waiting for me (1)" }).click();
  await qa.getByText(`Protocol signature page ${run}`).click();
  await signOpenRequest(qa, "qa");
  await qa.getByText("Every signer has signed. The signed copy is ready here and has been sent to TMF360 Document Intake for filing.").waitFor({ timeout: 90000 });
  check(await qa.getByText("Completed", { exact: true }).first().waitFor({ timeout: 15000 }).then(() => true, () => false), "request completed after the last signature");
  check(await qa.getByRole("button", { name: /Signed copy/ }).count() === 1, "signed copy is offered");
  await qa.screenshot({ path: shot("4-completed"), fullPage: true });

  // 5. Database: intake item, hashes, event chain.
  const { data: r } = await svc.from("sign_requests").select("*").eq("org_id", orgId).single();
  const { data: item } = await svc.from("intake_items").select("source, verification_status, file_hash, artifact_num").eq("id", r.intake_item_id).single();
  check(item?.source === "sign360" && item.verification_status === "verified" && item.file_hash === r.final_hash && item.artifact_num === "02.01.01", "signed copy is a verified Document Intake item");
  const { data: ev } = await svc.from("sign_events").select("event").eq("request_id", r.id).order("sequence_no");
  check(ev.map((e) => e.event).join(",") === "created,sent,signed,signed,completed,filed", `event log in order (${ev.map((e) => e.event).join(",")})`);
  const { data: chain } = await svc.rpc("verify_sign360_events", { p_request: r.id });
  check(chain.every((c) => c.is_valid), "event hash chain verifies");

  for (const [label, p] of [["lead", lead], ["qa", qa], ["pi", pi]]) check(p.errors.length === 0, `no page errors for ${label}${p.errors.length ? `: ${p.errors.join(" | ")}` : ""}`);
} catch (e) {
  failures.push(e.message);
  console.error("ERROR", e);
} finally {
  await browser?.close();
  if (orgId) {
    const { data: reqs } = await svc.from("sign_requests").select("source_path, final_path").eq("org_id", orgId);
    const { data: items } = await svc.from("intake_items").select("file_path").eq("org_id", orgId);
    const files = [...(reqs ?? []).flatMap((x) => [x.source_path, x.final_path]), ...(items ?? []).map((i) => i.file_path)].filter(Boolean);
    if (files.length) await svc.storage.from("Documents").remove(files);
    for (const t of ["sign_events", "sign_fields", "sign_signers", "sign_requests", "intake_items", "user_notifications", "user_roles"]) await svc.from(t).delete().eq("org_id", orgId);
    if (studyId) await svc.from("studies").delete().eq("id", studyId);
    for (const u of Object.values(users)) await svc.auth.admin.deleteUser(u.id);
    await svc.from("organizations").delete().eq("id", orgId);
  }
  fs.rmSync(pdfPath, { force: true });
  console.log(failures.length ? `\n${failures.length} FAILED:\n- ${failures.join("\n- ")}` : "\nALL PASSED");
  process.exit(failures.length ? 1 : 0);
}
