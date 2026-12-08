// End-to-end Part 30: Word and Excel files previewed in the viewer (VWR-01) and a scanned batch certified with one
// password (CCP-07). DEV only.
// Usage: start `next dev -p 3100` with .env.dev loaded, then: node tests/e2e/part30.mjs
import { createHash, randomUUID } from "node:crypto";
import JSZip from "jszip";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";
import { answerSigningIdentity } from "./signing.mjs";
process.loadEnvFile(".env.dev");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!url.includes("ikjusswwskrkjwxovgza")) throw new Error("not dev");
const svc = createClient(url, process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const run = randomUUID().slice(0, 8);
const studyCode = `E30-${run}`;
const email = `e2e-${run}@example.test`, password = `Pw-${randomUUID()}`;
const shot = (n) => `test-screenshots/e2e-part30-${n}.png`;
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
let orgId, userId, browser, page;

const zip = async (files) => { const z = new JSZip(); for (const [p, c] of Object.entries(files)) z.file(p, c); return z.generateAsync({ type: "uint8array" }); };
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';

try {
  const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-${run}`, type: "Sponsor" }]).select("id").single(), "org").data.id;
  userId = must(await svc.auth.admin.createUser({ email, password, email_confirm: true }), "user").data.user.id;
  must(await svc.from("user_roles").insert([{ user_id: userId, org_id: orgId, role: "TMF Lead", email, full_name: "Cora Certifier", is_active: true }]), "role");
  must(await svc.from("studies").insert([{ org_id: orgId, user_id: userId, study_id: studyCode, status: "Active", protocol: "E2E", phase: "Phase II", sponsor: "E2E" }]), "study");
  const add = async (title, name, type, bytes, artifact = "02.01.02") => {
    const hash = createHash("sha256").update(bytes).digest("hex");
    const path = `${orgId}/${studyCode}/${hash}.${name.split(".").pop()}`;
    must(await svc.storage.from("Documents").upload(path, bytes, { contentType: type, upsert: true }), "upload");
    must(await svc.from("documents").insert([{ org_id: orgId, user_id: userId, study_id: studyCode, status: "Approved", approved_at: new Date().toISOString(), approved_by: "seed@example.test",
      artifact_num: artifact, artifact_name: "Protocol", custom_file_name: title, file_path: path, file_name: name, file_type: type, file_hash: hash }]), "doc");
  };
  await add("Monitoring plan", "plan.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", await zip({
    "word/document.xml": `<w:document ${W}><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Monitoring Plan v2</w:t></w:r></w:p>
      <w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Visit frequency:</w:t></w:r><w:r><w:t xml:space="preserve"> every 6 weeks</w:t></w:r></w:p>
      <w:tbl><w:tr><w:tc><w:p><w:r><w:t>Site</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>CRA</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>`,
  }));
  await add("Enrolment log", "log.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", await zip({
    "xl/workbook.xml": `<workbook xmlns:r="r"><sheets><sheet name="Enrolment" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`,
    "xl/sharedStrings.xml": `<sst><si><t>Subject</t></si><si><t>S-007</t></si></sst>`,
    "xl/worksheets/sheet1.xml": `<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row><row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2"><v>0042</v></c></row></sheetData></worksheet>`,
  }));
  for (const t of ["Scan A", "Scan B"]) await add(t, `${t.replace(" ", "")}.pdf`, "application/pdf", new TextEncoder().encode(`%PDF-1.4 ${t} ${run}`));

  browser = await chromium.launch({ channel: "chrome" });
  page = await (await browser.newContext({ viewport: { width: 1500, height: 1000 } })).newPage();
  await answerSigningIdentity(page, email, password);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });
  await page.goto("http://localhost:3100/platform", { waitUntil: "networkidle", timeout: 120000 });
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', password);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.getByRole("button", { name: /^My tasks:/ }).waitFor({ timeout: 30000 });
  await page.getByRole("button", { name: "TMF Navigator" }).click();
  await page.getByRole("columnheader", { name: /Title/ }).first().waitFor({ timeout: 30000 });

  // VWR-01: Word and Excel previews.
  const openViewer = async (title) => {
    await page.getByRole("row").filter({ hasText: title }).first().click();
    await page.getByText("File history").waitFor({ timeout: 30000 });
    await page.getByRole("button", { name: / View$/ }).click();
    await page.getByTestId("office-preview").waitFor({ timeout: 30000 });
  };
  await openViewer("Monitoring plan");
  check(await page.getByRole("heading", { name: "Monitoring Plan v2" }).isVisible(), "the Word heading is shown");
  check(await page.getByText("Visit frequency:").isVisible() && await page.getByRole("cell", { name: "CRA" }).isVisible(), "Word text and tables are shown");
  check(await page.getByText("Preview: the original file is the record").isVisible(), "the preview says the original is the record");
  await page.screenshot({ path: shot("docx") });
  await page.getByRole("button", { name: "Close viewer" }).click();
  await openViewer("Enrolment log");
  check(await page.getByRole("cell", { name: "S-007" }).isVisible() && await page.getByRole("cell", { name: "0042" }).isVisible(), "Excel values are shown as saved");
  await page.screenshot({ path: shot("xlsx") });
  await page.getByRole("button", { name: "Close viewer" }).click();

  // CCP-07: certify a scanned batch.
  await page.getByLabel("Select Scan A").check();
  await page.getByLabel("Select Scan B").check();
  await page.getByRole("button", { name: /Certify 2 selected/ }).click();
  const dlg = page.getByRole("dialog", { name: "Certify selected documents" });
  await dlg.getByLabel("Batch method").selectOption("paper_scan");
  await dlg.getByLabel("Batch originals").fill("Site 101 binder, scanned 12 Oct");
  for (const l of ["Page count matches the original", "Every page is legible", "Nothing is missing (incl. annexes, signatures)", "Content is unaltered"]) await dlg.getByLabel(l).check();
  await dlg.getByLabel("Batch password").fill(password);
  await dlg.getByRole("button", { name: "Sign & certify batch" }).click();
  await page.getByText("2 documents certified as true copies (one electronic signature each).").waitFor({ timeout: 30000 });
  const { data: certs } = await svc.from("certified_copies").select("id").eq("org_id", orgId);
  check(certs?.length === 2, "two certified-copy records were made");
  await page.screenshot({ path: shot("done"), fullPage: true });
  check(errors.length === 0, `no page errors ${JSON.stringify(errors)}`);
} catch (e) {
  failures.push(e.message.split("\n")[0]);
  console.log(`FAIL ${e.message}`);
  if (page) await page.screenshot({ path: shot("error"), fullPage: true }).catch(() => {});
} finally {
  if (browser) await browser.close().catch(() => {});
  if (userId) await svc.from("user_roles").update({ is_active: false }).eq("user_id", userId);
  console.log("cleaned up");
  if (failures.length) { console.log(`\n${failures.length} FAILED`); process.exitCode = 1; } else console.log("\nALL PASSED");
}
