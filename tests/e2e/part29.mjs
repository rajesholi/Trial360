// End-to-end Part 29: module launcher (PLT-02), intake alias on New study (STU-01), column order (NAV-05), saved views
// (NAV-09), risk in the metadata panel (RSK-04) and the AI summary with QC flags in the viewer (VWR-04). DEV only.
// Usage: start `next dev -p 3100` with .env.dev loaded, then: node tests/e2e/part29.mjs
import { createHash, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";
import { openPanel } from "./lib/nav.mjs";
process.loadEnvFile(".env.dev");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL, anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!url.includes("ikjusswwskrkjwxovgza")) throw new Error("not dev");
const svc = createClient(url, process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const run = randomUUID().slice(0, 8);
const studyCode = `E29-${run}`, newStudy = `E29N-${run}`, alias = `e29-${run}`;
const email = `e2e-${run}@example.test`, password = `Pw-${randomUUID()}`;
const shot = (n) => `test-screenshots/e2e-part29-${n}.png`;
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
let orgId, userId, browser, page;

function twoPagePdf(label) {
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 5 0 R /Resources << /Font << /F1 7 0 R >> >> >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 6 0 R /Resources << /Font << /F1 7 0 R >> >> >>",
  ];
  const stream = (t) => { const s = `BT /F1 28 Tf 72 700 Td (${t}) Tj ET`; return `<< /Length ${s.length} >>\nstream\n${s}\nendstream`; };
  objs.push(stream(`${label} page 1`), stream(`${label} page 2`), "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  let out = "%PDF-1.4\n";
  const offsets = objs.map((o, i) => { const at = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

try {
  const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-${run}`, type: "Sponsor", code: "ACME" }]).select("id").single(), "org").data.id;
  userId = must(await svc.auth.admin.createUser({ email, password, email_confirm: true }), "user").data.user.id;
  must(await svc.from("user_roles").insert([{ user_id: userId, org_id: orgId, role: "System Administrator", email, full_name: "Vera Views", is_active: true }]), "role");
  const studyId = must(await svc.from("studies").insert([{ org_id: orgId, user_id: userId, study_id: studyCode, status: "Active", protocol: "E2E", phase: "Phase II", sponsor: "E2E" }]).select("id").single(), "study").data.id;
  const userDb = createClient(url, anon, { auth: { persistSession: false } });
  await userDb.auth.signInWithPassword({ email, password });
  must(await userDb.rpc("seed_study_tmf_config", { p_study_code: studyCode }), "seed");
  const artifact = must(await svc.from("tmf_config").select("artifact_num").eq("study_id", studyCode).eq("type", "artifact").eq("is_enabled", true).order("artifact_num").limit(1).single(), "artifact").data.artifact_num;
  const bytes = twoPagePdf("Summary");
  const hash = createHash("sha256").update(bytes).digest("hex");
  const path = `${orgId}/${studyCode}/${hash}.pdf`;
  must(await svc.storage.from("Documents").upload(path, bytes, { contentType: "application/pdf", upsert: true }), "upload");
  const docId = must(await svc.from("documents").insert([{ org_id: orgId, user_id: userId, study_id: studyCode, artifact_num: artifact, artifact_name: "Doc", status: "Approved",
    approved_at: new Date().toISOString(), approved_by: "seed@example.test", custom_file_name: "Summary plan", file_path: path, file_name: "summary.pdf", file_type: "application/pdf",
    file_hash: hash, owner: "Smith" }]).select("id").single(), "doc").data.id;
  must(await svc.from("ai_settings").insert([{ org_id: orgId, feature: "summary", enabled: true, change_reason: "e2e" }]), "ai");
  const base = { org_id: orgId, study_id: studyId, document_id: docId, file_hash: hash, model: "claude-test", model_version: "1", requested_by: userId };
  must(await svc.from("ai_recommendations").insert([
    { ...base, feature: "summary", prompt_version: "summary-v1", output: { summary: "A short plan.", key_points: [{ point: "Scope", page: 2 }] } },
    { ...base, feature: "pre_qc_checks", prompt_version: "preqc-v1", output: { flags: [{ check: "unsigned", severity: "high", detail: "Signature block empty", pages: [2] }] } },
  ]), "recs");

  browser = await chromium.launch({ channel: "chrome" });
  page = await (await browser.newContext({ viewport: { width: 1500, height: 1000 } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });
  await page.goto("http://localhost:3100/platform", { waitUntil: "networkidle", timeout: 120000 });
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', password);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.getByRole("button", { name: /^My tasks:/ }).waitFor({ timeout: 30000 });

  // The header shows the Trial360 logo (favicon) linking home; the module launcher was removed at the owner's request.
  const logo = page.getByRole("link", { name: "TMF360 home" });
  check(await logo.getAttribute("href") === "/platform" && await logo.locator('img[src="/favicon.ico"]').count() === 1, "header logo links home");
  check(await page.getByRole("button", { name: "Trial360 modules" }).count() === 0, "module launcher is gone");

  // NAV-05: column order, and NAV-09: saved views.
  await openPanel(page, "TMF Navigator");
  await page.getByRole("columnheader", { name: /Title/ }).first().waitFor({ timeout: 30000 });
  await page.getByRole("button", { name: /Columns/ }).click();
  await page.getByRole("button", { name: "Move Owner up" }).click();
  await page.getByRole("button", { name: "Move Owner up" }).click();
  const headers = await page.locator("thead th").allTextContents();
  const iOwner = headers.findIndex((h) => h.includes("Owner")), iLevel = headers.findIndex((h) => h.includes("TMF Level"));
  check(iOwner >= 0 && iOwner < iLevel, "Owner moved ahead of TMF Level in the grid");
  await page.getByRole("button", { name: /Columns/ }).click();
  await page.getByLabel("Search titles").fill("Summary");
  await page.getByRole("button", { name: /Views/ }).click();
  await page.getByLabel("Name for this view").fill("Summary docs");
  await page.getByRole("button", { name: "Save view" }).click();
  await page.getByRole("dialog", { name: "Saved views" }).getByRole("button", { name: "Summary docs", exact: true }).waitFor({ timeout: 15000 });
  await page.getByRole("button", { name: /Views/ }).click();
  await page.getByLabel("Search titles").fill("");
  await page.getByRole("button", { name: /Views/ }).click();
  await page.getByRole("dialog", { name: "Saved views" }).getByRole("button", { name: "Summary docs", exact: true }).click();
  await page.getByText("View “Summary docs” applied.").waitFor({ timeout: 15000 });
  check(await page.getByLabel("Search titles").inputValue() === "Summary", "applying a saved view restores the search");

  // RSK-04: risk in the metadata panel.
  await page.locator("tbody tr").first().click();
  await page.getByText("File history").waitFor({ timeout: 30000 });
  await page.getByText("Risk impact").waitFor({ timeout: 20000 });
  check(await page.getByText("Risk score").isVisible(), "the metadata panel shows risk impact and score");

  // VWR-04: AI summary with QC flags.
  await page.getByRole("button", { name: / View$/ }).click();
  await page.locator('canvas[aria-label="Page 1"]').first().waitFor({ timeout: 30000 });
  await page.getByRole("button", { name: /AI summary/ }).click();
  await page.getByText("A short plan.").waitFor({ timeout: 20000 });
  check(await page.getByText("Signature block empty").isVisible(), "the summary shows the AI pre-QC flags");
  await page.getByRole("button", { name: "Flag page 2" }).click();
  check(await page.getByLabel("Page number").inputValue() === "2", "a flag's page link moves the viewer to that page");
  await page.screenshot({ path: shot("viewer") });
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Close viewer" }).click().catch(() => {});

  // STU-01: intake alias on New study.
  await openPanel(page, "Dashboard");
  await openPanel(page, "Studies");
  await page.getByRole("button", { name: /New study/ }).first().click();
  await page.getByPlaceholder("e.g. OIL-BR-US-10").fill(newStudy);
  await page.getByPlaceholder("e.g. oil-101-tmf").fill(alias);
  await page.getByRole("button", { name: "Create study" }).click();
  await page.getByText(`Study ${newStudy} created with intake address ${alias}.`).waitFor({ timeout: 30000 });
  const { data: st } = await svc.from("studies").select("id").eq("org_id", orgId).eq("study_id", newStudy).single();
  const { data: addr } = await svc.from("study_intake_addresses").select("alias").eq("study_id", st.id).maybeSingle();
  check(addr?.alias === alias, "the intake email alias is set with the new study");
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
