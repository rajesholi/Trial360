// End-to-end Part 33: a study becomes a medical device study (device-only artifacts switch on); the medical device
// document-type pack is installed; a Draft document is checked out, others see the lock, and it is checked in by
// cancelling. DEV only.
// Usage: start `next dev -p 3100` with .env.dev loaded, then: node tests/e2e/part33.mjs
import { createHash, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";
import { openPanel } from "./lib/nav.mjs";
process.loadEnvFile(".env.dev");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL, anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!url.includes("ikjusswwskrkjwxovgza")) throw new Error("not dev");
const svc = createClient(url, process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const run = randomUUID().slice(0, 8);
const studyCode = `E33-${run}`;
const shot = (n) => `test-screenshots/e2e-part33-${n}.png`;
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
const users = {};
const paths = [];
let browser, orgId, docId;

function pdf(label) {
  const objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>"];
  const st = `BT /F1 24 Tf 72 700 Td (${label}) Tj ET`;
  objs.push(`<< /Length ${st.length} >>\nstream\n${st}\nendstream`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  let out = "%PDF-1.4\n";
  const offsets = objs.map((o, i) => { const at = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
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
  return page;
}

try {
  const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-${run}`, type: "Sponsor" }]).select("id").single(), "org").data.id;
  for (const [label, role, name] of [["admin", "System Administrator", "Ada Admin"], ["ctm", "Clinical Trial Manager", "Cam Manager"]]) {
    const email = `e2e-${run}-${label}@example.test`, password = `Pw-${randomUUID()}`;
    const id = must(await svc.auth.admin.createUser({ email, password, email_confirm: true }), "user").data.user.id;
    must(await svc.from("user_roles").insert([{ user_id: id, org_id: orgId, role, email, full_name: name, is_active: true }]), "role");
    users[label] = { id, email, password };
  }
  const studyId = must(await svc.from("studies").insert([{ org_id: orgId, user_id: users.admin.id, study_id: studyCode, status: "Startup", protocol: "E2E", phase: "Pivotal", sponsor: "E2E" }]).select("id").single(), "study").data.id;
  must(await svc.from("study_members").insert([{ org_id: orgId, study_id: studyCode, user_id: users.ctm.id, email: users.ctm.email, role: "Clinical Trial Manager", is_active: true }]), "member");
  const userDb = createClient(url, anon, { auth: { persistSession: false } });
  await userDb.auth.signInWithPassword({ email: users.admin.email, password: users.admin.password });
  must(await userDb.rpc("seed_study_tmf_config", { p_study_code: studyCode }), "seed");
  // Start as a drug study whose device-only artifacts are off.
  must(await svc.from("tmf_config").update({ is_enabled: false }).eq("study_id", studyCode).eq("type", "artifact").in("artifact_num", ["02.01.10", "05.02.19"]), "device off");
  const bytes = pdf(`cip ${run}`);
  const hash = createHash("sha256").update(bytes).digest("hex");
  const path = `${orgId}/${studyCode}/${hash}.pdf`;
  must(await svc.storage.from("Documents").upload(path, bytes, { contentType: "application/pdf" }), "upload");
  paths.push(path);
  docId = must(await svc.from("documents").insert([{ org_id: orgId, user_id: users.admin.id, study_id: studyCode, artifact_num: "02.01.02", artifact_name: "Protocol",
    custom_file_name: "Clinical Investigation Plan", status: "Draft", version: "1.0", file_path: path, file_name: "cip.pdf", file_type: "application/pdf", file_hash: hash }]).select("id").single(), "doc").data.id;

  browser = await chromium.launch({ channel: "chrome" });
  const admin = await login("admin");

  // 1. Product type → medical device.
  await openPanel(admin, "Study lifecycle");
  await admin.getByText("Product type").first().waitFor({ timeout: 60000 });
  await admin.locator("div", { has: admin.getByText("Product type", { exact: true }) }).getByRole("button", { name: "Change" }).last().click();
  await admin.getByLabel("Product type", { exact: true }).selectOption("device");
  await admin.getByLabel("Reason for the product type change").fill("Investigational device under ISO 14155");
  check(await admin.getByText(/device-only artifacts are switched on/).isVisible(), "what happens next explains the device-only artifacts");
  await admin.getByRole("button", { name: "Save product type" }).click();
  await admin.getByText("2 device-only artifact(s) switched on for this study.").waitFor({ timeout: 30000 });
  const { data: st } = await svc.from("studies").select("product_type").eq("id", studyId).single();
  check(st.product_type === "device", "study saved as a medical device study");

  // 2. Medical device document-type pack.
  await openPanel(admin, "TMF Configuration");
  await admin.getByRole("button", { name: /Organisation document types/ }).click();
  await admin.getByRole("button", { name: "Install medical device pack" }).click();
  await admin.getByLabel("Reason for installing the device pack").fill("First device sponsor");
  await admin.getByRole("button", { name: "Install device pack" }).click();
  await admin.getByText(/Medical device pack installed: 12 document type\(s\) and 2 plan item\(s\) added/).waitFor({ timeout: 30000 });
  await admin.getByRole("cell", { name: "Device Accountability Log" }).waitFor({ timeout: 30000 });
  check(true, "device document types listed");
  await admin.getByRole("cell", { name: "Device & combination studies" }).first().waitFor({ timeout: 30000 });
  check(await admin.getByRole("cell", { name: "02.01.10" }).isVisible(), "eTMF plan shows the device-only items without a reload");
  await admin.screenshot({ path: shot("device-pack"), fullPage: true });

  // 3. Check-out by the administrator; the CTM sees the lock; cancel check-out.
  const openRow = async (page) => {
    await openPanel(page, "TMF Navigator");
    await page.locator("tbody tr", { hasText: "Clinical Investigation Plan" }).first().click();
    await page.getByText("File history").waitFor({ timeout: 30000 });
  };
  await openRow(admin);
  await admin.getByRole("button", { name: "Check out" }).click();
  await admin.getByLabel("Check-out note").fill("Updating section 5");
  await admin.getByRole("button", { name: "Check out" }).last().click();
  await admin.getByText(/You checked this out on/).waitFor({ timeout: 30000 });
  check(true, "holder sees the document is checked out by them");

  const ctm = await login("ctm");
  await openRow(ctm);
  await ctm.getByText(/Checked out by Ada Admin since/).waitFor({ timeout: 30000 });
  check(await ctm.getByText("Note: Updating section 5").isVisible(), "others see who holds it and the note");
  check(await ctm.getByRole("button", { name: "Check out" }).count() === 0, "others cannot check it out");
  await ctm.screenshot({ path: shot("locked"), fullPage: true });

  await admin.getByRole("button", { name: "Cancel check-out" }).click();
  await admin.getByText(/You checked this out on/).waitFor({ state: "detached", timeout: 30000 });
  const { data: d } = await svc.from("documents").select("checked_out_by").eq("id", docId).single();
  check(d.checked_out_by === null, "cancel check-out releases the lock");
  check(admin.errors.length === 0 && ctm.errors.length === 0, `no page errors ${JSON.stringify([...admin.errors, ...ctm.errors])}`);
} catch (e) {
  failures.push(e.message.split("\n")[0]);
  console.log(`FAIL ${e.message}`);
} finally {
  if (browser) await browser.close().catch(() => {});
  if (docId) await svc.from("documents").update({ checked_out_by: null, checked_out_at: null, checkout_note: null }).eq("id", docId);
  if (paths.length) await svc.storage.from("Documents").remove(paths);
  for (const u of Object.values(users)) await svc.from("user_roles").update({ is_active: false }).eq("user_id", u.id);
  console.log("cleaned up");
  if (failures.length) { console.log(`\n${failures.length} FAILED`); process.exitCode = 1; } else console.log("\nALL PASSED");
}
