// End-to-end Part 28: oversight criteria, Check targeted artifacts, Initiate and a review (OVS-02/03/04), the step plan in
// Document Intake (WFL-03), the signature matrix (SIG-04), health by zone with a link to the Navigator (HLT-03), trend
// scope (HLT-06) and the node menu on a site (STU-05). DEV only.
// Usage: start `next dev -p 3100` with .env.dev loaded, then: node tests/e2e/part28.mjs
import { createHash, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";
import { openPanel } from "./lib/nav.mjs";
process.loadEnvFile(".env.dev");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL, anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!url.includes("ikjusswwskrkjwxovgza")) throw new Error("not dev");
const svc = createClient(url, process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const run = randomUUID().slice(0, 8);
const studyCode = `E28-${run}`;
const email = `e2e-${run}@example.test`, password = `Pw-${randomUUID()}`;
const shot = (n) => `test-screenshots/e2e-part28-${n}.png`;
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
let orgId, userId, browser, page;
const paths = [];

try {
  const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-${run}`, type: "Sponsor", code: "ACME" }]).select("id").single(), "org").data.id;
  userId = must(await svc.auth.admin.createUser({ email, password, email_confirm: true }), "user").data.user.id;
  must(await svc.from("user_roles").insert([{ user_id: userId, org_id: orgId, role: "System Administrator", email, full_name: "Olga Oversight", is_active: true }]), "role");
  const studyId = must(await svc.from("studies").insert([{ org_id: orgId, user_id: userId, study_id: studyCode, status: "Active", protocol: "E2E", phase: "Phase II", sponsor: "E2E" }]).select("id").single(), "study").data.id;
  const userDb = createClient(url, anon, { auth: { persistSession: false } });
  await userDb.auth.signInWithPassword({ email, password });
  must(await userDb.rpc("seed_study_tmf_config", { p_study_code: studyCode }), "seed");
  const artifact = must(await svc.from("tmf_config").select("artifact_num").eq("study_id", studyCode).eq("type", "artifact").eq("is_enabled", true).order("artifact_num").limit(1).single(), "artifact").data.artifact_num;
  const party = must(await svc.from("parties").insert([{ org_id: orgId, party_type: "site", name: `Site ${run}` }]).select("id").single(), "party").data.id;
  const de = must(await svc.from("study_countries").insert([{ org_id: orgId, study_id: studyId, country_code: "DE" }]).select("id").single(), "country").data.id;
  const siteId = must(await svc.from("study_sites").insert([{ org_id: orgId, study_id: studyId, study_country_id: de, site_number: "101", site_party_id: party, display_name: "Berlin", status: "ongoing" }]).select("id").single(), "site").data.id;
  const file = async (label) => {
    const bytes = new TextEncoder().encode(`%PDF-1.4 e2e28 ${label} ${run}`);
    const hash = createHash("sha256").update(bytes).digest("hex");
    const path = `${orgId}/${studyCode}/${hash}.pdf`;
    must(await svc.storage.from("Documents").upload(path, bytes, { contentType: "application/pdf", upsert: true }), "upload");
    paths.push(path);
    return { path, hash, size: bytes.length };
  };
  for (const t of ["Plan A", "Plan B", "Plan C", "Plan D"]) {
    const f = await file(t);
    must(await svc.from("documents").insert([{ org_id: orgId, user_id: userId, study_id: studyCode, artifact_num: artifact, artifact_name: "Doc", status: "Approved",
      approved_at: new Date().toISOString(), approved_by: "seed@example.test", custom_file_name: t, file_path: f.path, file_name: `${t}.pdf`, file_type: "application/pdf", file_hash: f.hash }]), "doc");
  }
  const f = await file("intake");
  must(await svc.from("intake_items").insert([{ org_id: orgId, study_id: studyId, file_path: f.path, file_name: "intake.pdf", file_type: "application/pdf", file_size_bytes: f.size,
    file_hash: f.hash, verification_status: "verified", status: "indexed", artifact_num: artifact, title: "Intake with own plan", created_by: userId }]), "intake");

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

  // OVS-02/03/04: criteria, Check targeted artifacts, Initiate, a review.
  await openPanel(page, "Risk & oversight");
  await page.getByRole("button", { name: /New activity/ }).click();
  await page.getByLabel("Title *").fill("Quarterly sample");
  await page.getByLabel("Rationale *").fill("Planned TMF review");
  await page.getByLabel("Rationale type").selectOption("planned");
  await page.getByLabel("Sample percentage").fill("50");
  await page.getByLabel("Review duration (days)").fill("5");
  await page.getByRole("button", { name: `Zone ${artifact.slice(0, 2)}` }).click();
  await page.locator("label", { hasText: "Olga Oversight" }).locator('input[type="checkbox"]').check();
  await page.getByRole("button", { name: /Check targeted artifacts/ }).click();
  await page.getByText("4 documents match; the sample takes 2.").waitFor({ timeout: 15000 });
  check(true, "Check targeted artifacts shows matching and sample counts");
  await page.getByRole("button", { name: "Create activity" }).click();
  await page.getByText(/Selection: zones .* sample 50% · 5 day review/).waitFor({ timeout: 15000 });
  await page.getByRole("button", { name: /Initiate$/ }).click();
  await page.getByRole("button", { name: /^Initiate OVS-/ }).click();
  await page.getByText("Oversight initiated: review tasks created.").waitFor({ timeout: 15000 });
  await page.getByRole("button", { name: /No issue for Plan/ }).first().click();
  await page.getByText("Review recorded.").waitFor({ timeout: 15000 });
  const { data: rv } = await svc.from("oversight_reviews").select("status").eq("org_id", orgId);
  check(rv?.length === 2 && rv.filter((r) => r.status === "done").length === 1, "two review tasks were sampled and one is done");
  await page.screenshot({ path: shot("oversight"), fullPage: true });

  // WFL-03: the step plan in Document Intake.
  await openPanel(page, "Document Intake");
  await page.getByText("Steps after submission (from the File Plan)").waitFor({ timeout: 20000 });
  await page.getByRole("button", { name: "Adjust for this document" }).click();
  await page.getByLabel("Days for step 1").fill("12");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByText("Saved.").waitFor({ timeout: 15000 });
  const { data: it } = await svc.from("intake_items").select("planned_steps").eq("org_id", orgId).single();
  check(it?.planned_steps?.[0]?.duration_days === 12, "the adjusted step plan is saved on the intake item");

  // SIG-04: signature matrix in TMF Configuration.
  await openPanel(page, "TMF Configuration");
  const matrix = page.getByLabel("Signature matrix");
  await matrix.getByText("“Oversight review completed”").waitFor({ timeout: 20000 });
  check(await matrix.getByText("Attestation (set above)").isVisible(), "the matrix shows the QC decision control from the setting");

  // HLT-03/06: zone breakdown, link to the Navigator, trend scope.
  await openPanel(page, "TMF Health & Readiness");
  const tax = page.getByLabel("By zone and artifact");
  await tax.waitFor({ timeout: 30000 });
  await page.getByLabel("Trend for").selectOption({ label: "Site 101 · Berlin (active)" });
  check(true, "the trend can be shown for a site");
  await tax.getByRole("button", { name: new RegExp(`^Open ${artifact.slice(0, 2)} .* in the Navigator$`) }).click();
  await page.getByRole("columnheader", { name: /Title/ }).first().waitFor({ timeout: 20000 });
  const shown = await page.getByText("Plan A", { exact: true }).first().waitFor({ timeout: 20000 }).then(() => true, () => false);
  check(shown, "Records opens the Navigator on that zone");

  // STU-05: node menu on a site.
  await page.getByRole("button", { name: "My Trial" }).click();
  await page.getByRole("button", { name: "Expand" }).first().click();
  await page.getByRole("button", { name: "Actions for 101 · Berlin" }).click();
  await page.getByRole("menuitem", { name: /Change state/ }).click();
  await page.getByLabel("New state").selectOption("deactivated");
  await page.getByLabel("Reason for the state change").fill("Site closed by sponsor");
  await page.getByRole("button", { name: "Change state" }).click();
  await page.getByText("101 · Berlin: state changed to Deactivated.").waitFor({ timeout: 15000 });
  const { data: st } = await svc.from("study_sites").select("status").eq("id", siteId).single();
  check(st?.status === "deactivated", "the site is deactivated from the node menu");
  await page.getByRole("button", { name: "Actions for DE" }).click();
  await page.getByRole("menuitem", { name: /Add expected artifact/ }).click();
  check(await page.getByText(/Expected artifact|Add expected/i).first().isVisible(), "Add expected artifact opens from a country node");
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
