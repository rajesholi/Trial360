// End-to-end Part 31 (Study Story): a TMF Lead opens the story, links a document the TMF already holds, sees the
// event complete and an out-of-order initiation report flagged, then starts an upload that opens Document Intake
// with the artifact preset. DEV only.
// Usage: start `next dev -p 3100` with .env.dev loaded, then: node tests/e2e/part31.mjs
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";
import { openPanel } from "./lib/nav.mjs";
process.loadEnvFile(".env.dev");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL, anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!url.includes("ikjusswwskrkjwxovgza")) throw new Error("not dev");
const svc = createClient(url, process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const run = randomUUID().slice(0, 8);
const studyCode = `E31-${run}`;
const email = `e2e-${run}-lead@example.test`;
const password = `Pw-${randomUUID()}`;
const shot = (n) => `test-screenshots/e2e-part31-${n}.png`;
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
let browser, page, userId;

try {
  const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
  const orgId = must(await svc.from("organizations").insert([{ name: `e2e-${run}`, type: "Sponsor", code: "ACME" }]).select("id").single(), "org").data.id;
  userId = must(await svc.auth.admin.createUser({ email, password, email_confirm: true }), "user").data.user.id;
  must(await svc.from("user_roles").insert([{ user_id: userId, org_id: orgId, role: "TMF Lead", email, full_name: "Tess Lead", is_active: true }]), "role");
  const studyId = must(await svc.from("studies").insert([{ org_id: orgId, user_id: userId, study_id: studyCode, status: "Active", protocol: "E2E", phase: "Phase II", sponsor: "E2E" }]).select("id").single(), "study").data.id;
  const db = createClient(url, anon, { auth: { persistSession: false } });
  must(await db.auth.signInWithPassword({ email, password }), "sign in");
  must(await db.rpc("seed_study_tmf_config", { p_study_code: studyCode }), "seed");
  const party = must(await svc.from("parties").insert([{ org_id: orgId, party_type: "site", name: `Clinic ${run}` }]).select("id").single(), "party").data.id;
  const us = must(await svc.from("study_countries").insert([{ org_id: orgId, study_id: studyId, country_code: "US" }]).select("id").single(), "country").data.id;
  const sites = {};
  for (const [n, name] of [["101", "Boston Medical Center"], ["102", "Riverside Hospital"]]) {
    sites[n] = must(await svc.from("study_sites").insert([{ org_id: orgId, study_id: studyId, study_country_id: us, site_number: n, site_party_id: party, display_name: name }]).select("id").single(), "site").data.id;
  }
  must(await db.from("milestones").insert([{ study_id: studyId, scope_type: "site", scope_id: sites["101"], milestone_type: "SITE_ETHICS_APPROVAL", planned_date: "2026-03-10" }]), "milestone");
  const doc = (fields) => svc.from("documents").insert([{ org_id: orgId, user_id: userId, study_id: studyCode, status: "Approved", file_path: `e2e/${run}/${randomUUID()}.pdf`, study_country_id: us, ...fields }]);
  // The country's regulatory decision and site 101's contract are expected, then filed, so they link automatically.
  for (const [step, num, site] of [["REGULATORY", "03.01.02", null], ["CONTRACT", "05.02.12", sites["101"]], ["INITIATION", "05.03.01", sites["101"]]]) {
    must(await db.rpc("story_expect", { p_study: studyId, p_step: step, p_artifact_num: num, p_country: us, p_site: site }), `expect ${step}`);
  }
  must(await doc({ artifact_num: "03.01.02", artifact_name: "Regulatory Authority Decision", custom_file_name: `FDA decision ${run}`, effective_date: "2026-02-01" }), "ra");
  must(await doc({ artifact_num: "05.02.12", artifact_name: "Clinical Trial Agreement", custom_file_name: `CTA 101 ${run}`, study_site_id: sites["101"], effective_date: "2026-02-15" }), "cta");
  must(await doc({ artifact_num: "05.03.01", artifact_name: "Trial Initiation Monitoring Report", custom_file_name: `SIV report 101 ${run}`, study_site_id: sites["101"], effective_date: "2026-03-15" }), "siv");
  // Filed but not claimed by any expected artifact: the story suggests it.
  must(await doc({ artifact_num: "04.01.02", artifact_name: "IRB or IEC Decision", custom_file_name: `IRB approval 101 ${run}`, study_site_id: sites["101"], effective_date: "2026-03-20" }), "irb");

  browser = await chromium.launch({ channel: "chrome" });
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("http://localhost:3100/platform", { waitUntil: "networkidle", timeout: 120000 });
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', password);
  await page.getByRole("button", { name: "Log in" }).click();
  await openPanel(page, "Study Story");
  await page.getByText("What happened at each site, in order").waitFor({ timeout: 60000 });
  await page.getByTitle("Ethics Approval: Delayed").first().waitFor({ timeout: 30000 });
  check(true, "site 101 opens with Ethics Approval delayed");
  await page.screenshot({ path: shot("1-map"), fullPage: true });

  await page.getByTitle("Ethics Approval: Delayed").first().click();
  await page.getByText("Found in the TMF: 1 document not linked yet").waitFor({ timeout: 15000 });
  check(true, "the unlinked IRB decision is suggested");
  await page.getByRole("button", { name: "Review and link" }).click();
  await page.getByText(`IRB approval 101 ${run}`).waitFor();
  await page.screenshot({ path: shot("2-link-modal"), fullPage: true });
  await page.getByRole("button", { name: "Link document" }).click();
  await page.getByText("Linked to Ethics Approval for Site 101").waitFor({ timeout: 15000 });
  await page.getByTitle("Ethics Approval: Completed").first().waitFor({ timeout: 15000 });
  check(true, "linking completes Ethics Approval");

  await page.getByTitle(/^Site Initiation Visit:/).first().click();
  await page.getByText("Order check").waitFor({ timeout: 15000 });
  check(await page.getByText(`SIV report 101 ${run} (15 Mar 2026) is dated before IRB approval 101 ${run} (20 Mar 2026) for Ethics Approval.`).isVisible(),
    "the initiation report dated before the IRB decision is flagged");
  check(await page.getByText("Ethics Approval has no Final document yet").count() === 0, "a linked prerequisite is no longer reported missing");
  await page.getByText(/^Audit trail \(\d+\)/).click();
  check(await page.getByText(/Linked .*SIV report 101/).first().isVisible(), "the audit trail shows who linked the initiation report");
  await page.screenshot({ path: shot("3-sequence"), fullPage: true });

  await page.getByTitle(/^Site Activation:/).first().click();
  await page.getByRole("button", { name: "Upload new" }).click();
  await page.getByRole("button", { name: "Open Document Intake" }).click();
  await page.getByText("From the Study Story: files you add now start as").waitFor({ timeout: 30000 });
  check(await page.getByText("05.02.17 IP Site Release Documentation").isVisible(), "Document Intake opens with the artifact preset");
  await page.screenshot({ path: shot("4-intake"), fullPage: true });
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
