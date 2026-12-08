// End-to-end Part 67 (docs/part67-plan.md): a coordinator switches Ask Trinity on in ISF Settings, asks a question,
// the real model answers from the ISF with a page reference, the source opens the record at that page, and a
// question about the consent form gets nothing from the consent record. Calls the real AI service (Haiku, about a
// cent). DEV Supabase only.
// Usage: start `next dev -p 3100` with .env.dev loaded, then: node tests/e2e/isf-trinity.mjs
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { chromium } from "playwright";
process.loadEnvFile(".env.dev");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!url.includes("ikjusswwskrkjwxovgza")) throw new Error("not dev");
const svc = createClient(url, process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const BASE = process.env.E2E_BASE ?? "http://localhost:3100";
const run = randomUUID().slice(0, 8);
const coord = { email: `e2e-isftri-${run}@example.test`, password: `Pw-${randomUUID()}` };
mkdirSync("test-screenshots", { recursive: true });
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
let browser;

async function pdf(pages) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const lines of pages) {
    const p = doc.addPage([595, 842]);
    lines.forEach((t, i) => p.drawText(t, { x: 50, y: 780 - i * 18, size: 11, font }));
  }
  return doc.save();
}

try {
  const orgId = must(await svc.from("organizations").insert([{ name: `e2e-isftri-${run}`, type: "Site" }]).select("id").single(), "org").data.id;
  const userId = must(await svc.auth.admin.createUser({ email: coord.email, password: coord.password, email_confirm: true }), "user").data.user.id;
  must(await svc.from("user_roles").insert([{ user_id: userId, org_id: orgId, role: "Site Coordinator", email: coord.email, full_name: "Casey Coord", is_active: true }]), "role");
  const studyId = must(await svc.from("studies").insert([{ org_id: orgId, user_id: userId, study_id: `E2TR-${run}`, status: "Active", protocol: "ISF Trinity", phase: "Phase II", sponsor: "E2E" }]).select("id").single(), "study").data.id;
  const siteId = must(await svc.from("sites").insert([{ org_id: orgId, site_name: `E2E Trinity ${run}`, site_code: "101", pi_name: "Dr Pat Lee", status: "Active" }]).select("id").single(), "site").data.id;
  must(await svc.from("site_studies").insert([{ site_id: siteId, study_id: studyId, org_id: orgId, status: "Active" }]), "site study");

  // The ISF and two records, filed through the API as the coordinator.
  const user = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  const session = must(await user.auth.signInWithPassword(coord), "sign in").data.session;
  const api = async (path, body) => {
    const res = await fetch(`${BASE}/api/v1${path}`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify(body) });
    const json = await res.json();
    if (!res.ok) throw new Error(`${path}: ${res.status} ${JSON.stringify(json)}`);
    return json;
  };
  const indexId = (await api("/isf/index", { site_id: siteId, study_id: studyId })).index_id;
  const items = must(await svc.from("isf_index_items").select("id, subartifact_code").eq("index_id", indexId).in("subartifact_code", ["ISF_05.02.01-02", "ISF_03.02.01-08"]), "items").data;
  const item = Object.fromEntries(items.map((i) => [i.subartifact_code, i.id]));
  const file = async (code, title, bytes, name, type) => {
    const staging = `${siteId}/staging/${userId}/${run}-${randomUUID().slice(0, 6)}/${name}`;
    must(await user.storage.from("isf-documents").upload(staging, new Blob([bytes], { type }), { contentType: type }), "upload");
    const receipt = await api("/isf/uploads", { site_id: siteId, study_id: studyId, staging_path: staging, file_name: name });
    return (await api("/isf/records", { item_id: item[code], receipt_id: receipt.receipt_id, title })).record_id;
  };
  const irb = await file("ISF_05.02.01-02", "IRB continuing approval letter", await pdf([
    ["Riverside Institutional Review Board", `Protocol E2TR-${run}`, "Cover letter to the Principal Investigator, Dr Pat Lee."],
    ["Continuing review decision", "The IRB granted continuing approval of the protocol on 2026-09-28.", "This approval expires on 2027-09-27.", "Submit the next continuing review before that date."],
  ]), "irb-approval.pdf", "application/pdf");
  const consent = await file("ISF_03.02.01-08", "Signed ICF participant 007", new TextEncoder().encode("Participant Robin Example signed ICF version 3 on 2026-10-02."), "icf-007.txt", "text/plain");
  // Approval is an e-signature in the product; the fixture sets it directly (service role, DEV only).
  for (const id of [irb, consent]) must(await svc.from("isf_documents").update({ status: "Approved" }).eq("id", id), "approve");

  browser = await chromium.launch({ channel: "chrome" });
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 950 } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });
  await page.goto(`${BASE}/site360/login`, { waitUntil: "networkidle", timeout: 120000 });
  await page.fill('input[type="email"]', coord.email);
  await page.fill('input[type="password"]', coord.password);
  await page.getByRole("button", { name: /sign in/i }).first().click();
  await page.waitForURL(/\/site360(\/)?$/, { timeout: 60000 }).catch(() => {});
  await page.goto(`${BASE}/site360/isf?panel=trinity`, { waitUntil: "networkidle", timeout: 120000 });

  // Off: the panel explains and points to Settings.
  await page.getByText("Ask Trinity is off for this site").waitFor({ timeout: 60000 });
  check(true, "Ask Trinity panel says it is off by default");
  await page.getByRole("button", { name: "Open Settings to switch it on" }).click();
  check(await page.getByText("never read, whoever asks").isVisible(), "Settings explains consent and unblinding are never read");
  const askCard = page.locator("div", { has: page.getByText("Ask Trinity", { exact: true }) }).filter({ has: page.getByRole("button", { name: "Switch on…" }) }).last();
  await askCard.getByRole("button", { name: "Switch on…" }).click();
  const sw = page.locator('div[role="dialog"][aria-label="Switch on Ask Trinity"]');
  await sw.locator("textarea").fill("E2E pilot of Ask Trinity");
  await sw.getByRole("button", { name: "Switch on" }).click();
  await sw.waitFor({ state: "detached", timeout: 60000 });
  const setting = must(await svc.from("isf_ai_settings").select("ask_trinity, filing_suggestions").eq("site_id", siteId).single(), "setting").data;
  check(setting.ask_trinity === true && setting.filing_suggestions === false, "switch saved (filing suggestions untouched)");
  // The page text is read after the response (in the background): wait for it.
  let status = [];
  for (let i = 0; i < 30 && status.length < 2; i++) {
    status = must(await svc.from("isf_text_status").select("document_id, status, pages").eq("site_id", siteId), "status").data;
    if (status.length < 2) await new Promise((r) => setTimeout(r, 2000));
  }
  check(status.some((s) => s.document_id === irb && s.status === "indexed" && s.pages === 2), "IRB letter indexed with 2 pages");
  check(status.some((s) => s.document_id === consent && s.status === "excluded"), "consent record excluded, not read");

  // Ask.
  await page.getByRole("button", { name: /Ask Trinity/ }).first().click();
  await page.getByLabel("Your question").fill("When does the IRB approval expire?");
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await page.getByText("AI answer · check the source").first().waitFor({ timeout: 120000 }).catch(async (e) => {
    await page.screenshot({ path: "test-screenshots/isf-trinity-fail.png" });
    console.log((await page.locator("main").innerText()).slice(0, 1500));
    throw e;
  });
  const answer = await page.locator("text=AI answer · check the source").first().locator("xpath=../..").innerText();
  check(/2027-09-27|27 September 2027|September 27, 2027/.test(answer), "answer gives the expiry date from the letter");
  check(/p\. 2/.test(answer), "answer cites page 2");
  await page.screenshot({ path: "test-screenshots/isf-trinity-answer.png" });
  await page.getByRole("button", { name: /IRB continuing approval letter/ }).first().click();
  const frame = page.locator('iframe[title="Preview"]');
  await frame.waitFor({ timeout: 60000 });
  check(/#page=2$/.test(await frame.getAttribute("src")), "source opens the record at page 2");
  const recordDialog = page.locator('div[role="dialog"][aria-label^="Record "]');
  await recordDialog.getByRole("button", { name: "Close", exact: true }).click();
  await recordDialog.waitFor({ state: "detached", timeout: 30000 });

  // Consent stays out.
  await page.getByLabel("Your question").fill("What does the signed consent form for participant 007 say?");
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await page.waitForFunction(() => document.querySelectorAll('[aria-label="Helpful"]').length >= 2, null, { timeout: 120000 });
  const all = await page.locator("main").innerText();
  check(!/Robin/.test(all), "consent content never appears");
  const msgs = must(await svc.from("isf_trinity_messages").select("role, text").eq("org_id", orgId).order("seq"), "messages").data;
  check(msgs.length === 4 && !msgs.some((m) => /Robin/.test(m.text)), "4 messages stored, none with consent content");
  const usage = must(await svc.from("trinity_usage").select("kind").eq("org_id", orgId), "usage").data;
  check(usage.length === 2 && usage.every((u) => u.kind === "isf_chat"), "2 answers costed as isf_chat");
  await page.screenshot({ path: "test-screenshots/isf-trinity-consent.png" });
  check(errors.length === 0, `no page errors (${errors.join(" | ")})`);
} catch (e) {
  console.error(e);
  failures.push(String(e));
} finally {
  await browser?.close();
  console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL PASSED");
  process.exit(failures.length ? 1 : 0);
}
