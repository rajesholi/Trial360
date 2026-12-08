// End-to-end Part 66 (Trinity cites the exact page): real browser, DEV Supabase only. A TMF Lead asks Trinity about
// a fact on page 3 of a filed 3-page protocol; the proof chip shows "p. 3" and links to ?doc=…&page=3; that link
// opens the platform viewer on page 3. Page text is seeded as the text index stores it (the indexer itself is covered
// by tests/integration/part66-page-search.test.ts).
// Usage: start `next dev -p 3100` with .env.dev loaded (SUPABASE_SERVICE_ROLE_KEY=$DEV_SUPABASE_SERVICE_ROLE_KEY), then: node tests/e2e/part66-pages.mjs
import { createHash, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { chromium } from "playwright";
process.loadEnvFile(".env.dev");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!url.includes("ikjusswwskrkjwxovgza")) throw new Error("not dev");
const svc = createClient(url, process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const run = randomUUID().slice(0, 8);
const base = "http://localhost:3100";
const shot = (n) => `test-screenshots/e2e-part66-${n}.png`;
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
const email = `e2e-${run}-lead@example.test`;
const password = `Pw-${randomUUID()}`;
const code = `E2E-${run}`;
const PAGES = ["Clinical Study Protocol QX-66. Synopsis.", "Inclusion criteria: adults aged 18 to 65.", "Serious adverse events are reported to the sponsor within 24 hours of awareness."];
let orgId, userId, studyId, docId, filePath, browser;

try {
  const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data; };
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-${run}-sponsor`, type: "Sponsor" }]).select("id").single(), "org").id;
  userId = must(await svc.auth.admin.createUser({ email, password, email_confirm: true }), "user").user.id;
  must(await svc.from("user_roles").insert([{ user_id: userId, org_id: orgId, role: "TMF Lead", email, is_active: true }]), "role");
  studyId = must(await svc.from("studies").insert([{ org_id: orgId, user_id: userId, study_id: code, status: "Startup" }]).select("id").single(), "study").id;
  must(await svc.from("study_members").insert([{ org_id: orgId, study_id: code, user_id: userId, email, role: "TMF Lead", is_active: true }]), "member");
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (const t of PAGES) pdf.addPage([600, 800]).drawText(t, { x: 30, y: 760, size: 11, font });
  const bytes = await pdf.save();
  const hash = createHash("sha256").update(bytes).digest("hex");
  filePath = `${orgId}/${code}/${hash}-protocol.pdf`;
  must(await svc.storage.from("Documents").upload(filePath, bytes, { contentType: "application/pdf" }), "upload");
  docId = must(await svc.from("documents").insert([{ org_id: orgId, user_id: userId, study_id: code, artifact_name: "Protocol", artifact_num: "02.01.02", status: "Approved",
    approved_at: new Date().toISOString(), approved_by: email, custom_file_name: "Protocol QX-66 v1.0", file_path: filePath, file_name: "protocol.pdf", file_type: "application/pdf", file_hash: hash }]).select("id").single(), "document").id;
  must(await svc.from("document_text").insert([{ document_id: docId, org_id: orgId, file_hash: hash, status: "indexed", pages: 3, content: PAGES.join(" "), page_index: "v1" }]), "text");
  must(await svc.from("document_text_pages").insert(PAGES.map((content, i) => ({ document_id: docId, org_id: orgId, file_hash: hash, page_no: i + 1, content }))), "pages");

  browser = await chromium.launch({ channel: "chrome" });
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${base}/platform`, { waitUntil: "networkidle", timeout: 180000 });
  await page.waitForSelector('input[type="password"]', { timeout: 180000 });
  await page.fill('input[type="email"], input[placeholder*="organisation"]', email);
  await page.fill('input[type="password"]', password);
  await page.getByRole("button", { name: /log in/i }).click();
  await page.waitForTimeout(6000);

  // 1. The page link itself opens the viewer on that page.
  await page.goto(`${base}/platform/studies/${studyId}/navigator?doc=${docId}&page=3`, { waitUntil: "networkidle", timeout: 180000 });
  const pageBox = page.getByLabel("Page number");
  await pageBox.waitFor({ timeout: 90000 });
  await page.waitForTimeout(1500);
  check(await pageBox.inputValue() === "3", "deep link: ?doc=…&page=3 opens the viewer on page 3");
  await page.screenshot({ path: shot("viewer-page3") });
  await page.goto(`${base}/platform/studies/${studyId}/navigator?doc=${docId}&page=99`, { waitUntil: "networkidle", timeout: 180000 });
  await pageBox.waitFor({ timeout: 90000 });
  await page.waitForTimeout(1500);
  check(await pageBox.inputValue() === "1", "deep link: a page past the end falls back to page 1");

  // 2. Trinity cites the page (only when this server has an AI key).
  await page.goto(`${base}/trinity?study=${studyId}`, { waitUntil: "networkidle", timeout: 180000 });
  await page.getByPlaceholder(/Ask about/).waitFor({ timeout: 90000 });
  await page.getByPlaceholder(/Ask about/).fill("Within how many hours must serious adverse events be reported to the sponsor? Use the protocol text.");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  const answered = page.getByText(/Trinity AI answers from TMF data/);
  const failed = page.locator('[role="alert"]:not(#__next-route-announcer__)').filter({ hasText: /\S/ });
  await Promise.race([answered.first().waitFor({ timeout: 180000 }), failed.first().waitFor({ timeout: 180000 })]);
  if (await answered.first().isVisible()) {
    const link = page.locator(`a[href*="doc=${docId}&page=3"]`);
    check(await link.count() > 0, "chat: a proof link points to page 3 of the protocol");
    check(await page.getByText("p. 3", { exact: true }).first().isVisible(), "chat: the proof chip shows p. 3");
    await page.screenshot({ path: shot("chat") });
  } else {
    console.log(`INFO chat: no AI answer on this server (${(await failed.first().innerText()).trim()})`);
  }
  check(errors.length === 0, `no page errors${errors.length ? ": " + errors.join(" | ") : ""}`);
} catch (e) {
  check(false, `run: ${e.message.split("\n")[0]}`);
} finally {
  await browser?.close();
  if (orgId) {
    for (const t of ["trinity_chats", "trinity_usage", "trinity_feedback"]) await svc.from(t).delete().eq("org_id", orgId);
    if (docId) {
      await svc.from("document_text_pages").delete().eq("document_id", docId);
      await svc.from("document_text").delete().eq("document_id", docId);
      await svc.from("documents").delete().eq("id", docId);
    }
    if (filePath) await svc.storage.from("Documents").remove([filePath]);
    for (const t of ["study_members", "user_roles"]) await svc.from(t).delete().eq("org_id", orgId);
    if (studyId) await svc.from("studies").delete().eq("id", studyId);
  }
  if (userId) await svc.auth.admin.deleteUser(userId);
  if (orgId) await svc.from("organizations").delete().eq("id", orgId);
}
console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL PASS");
process.exit(failures.length ? 1 : 0);
