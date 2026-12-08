// End-to-end Part 25 (USR-06): an administrator limits a CRA to site 101 in "CRO & site access"; the CRA's
// Navigator then shows study-level and site-101 documents but not site 102's. DEV only.
// Usage: start `next dev -p 3100` with .env.dev loaded, then: node tests/e2e/site-access.mjs
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";
import { openPanel } from "./lib/nav.mjs";
process.loadEnvFile(".env.dev");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL, anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!url.includes("ikjusswwskrkjwxovgza")) throw new Error("not dev");
const svc = createClient(url, process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const run = randomUUID().slice(0, 8);
const studyCode = `E25-${run}`;
const adminEmail = `e2e-${run}-admin@example.test`, craEmail = `e2e-${run}-cra@example.test`;
const password = `Pw-${randomUUID()}`;
const shot = (n) => `test-screenshots/e2e-part25-${n}.png`;
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
let orgId, browser, page;
const userIds = [];

async function signIn(ctx, email) {
  const p = await ctx.newPage();
  await p.goto("http://localhost:3100/platform", { waitUntil: "networkidle", timeout: 120000 });
  await p.fill('input[type="email"]', email);
  await p.fill('input[type="password"]', password);
  await p.getByRole("button", { name: "Log in" }).click();
  return p;
}

try {
  const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-${run}`, type: "Sponsor", code: "ACME" }]).select("id").single(), "org").data.id;
  for (const [email, role, name] of [[adminEmail, "System Administrator", "Ada Admin"], [craEmail, "CRA", "Carl CRA"]]) {
    const id = must(await svc.auth.admin.createUser({ email, password, email_confirm: true }), "user").data.user.id;
    userIds.push(id);
    must(await svc.from("user_roles").insert([{ user_id: id, org_id: orgId, role, email, full_name: name, is_active: true }]), "role");
  }
  const studyId = must(await svc.from("studies").insert([{ org_id: orgId, user_id: userIds[0], study_id: studyCode, status: "Active", protocol: "E2E", phase: "Phase II", sponsor: "E2E" }]).select("id").single(), "study").data.id;
  must(await svc.from("study_members").insert([{ org_id: orgId, study_id: studyCode, user_id: userIds[1], email: craEmail, full_name: "Carl CRA", role: "CRA", is_active: true }]), "member");
  const adminDb = createClient(url, anon, { auth: { persistSession: false } });
  await adminDb.auth.signInWithPassword({ email: adminEmail, password });
  must(await adminDb.rpc("seed_study_tmf_config", { p_study_code: studyCode }), "seed");
  const art = must(await svc.from("tmf_config").select("artifact_num, artifact_name").eq("study_id", studyCode).eq("type", "artifact").eq("is_enabled", true).order("artifact_num").limit(1).single(), "artifact").data;
  const party = must(await svc.from("parties").insert([{ org_id: orgId, party_type: "site", name: `Clinic ${run}` }]).select("id").single(), "party").data.id;
  const de = must(await svc.from("study_countries").insert([{ org_id: orgId, study_id: studyId, country_code: "DE" }]).select("id").single(), "country").data.id;
  const sites = {};
  for (const n of ["101", "102"]) sites[n] = must(await svc.from("study_sites").insert([{ org_id: orgId, study_id: studyId, study_country_id: de, site_number: n, site_party_id: party, display_name: `Clinic ${n}`, status: "ongoing" }]).select("id").single(), "site").data.id;
  for (const [title, site] of [[`Protocol ${run}`, null], [`Visit log 101 ${run}`, sites["101"]], [`Visit log 102 ${run}`, sites["102"]]]) {
    must(await svc.from("documents").insert([{ org_id: orgId, user_id: userIds[0], study_id: studyCode, artifact_num: art.artifact_num, artifact_name: art.artifact_name,
      status: "Draft", custom_file_name: title, study_country_id: site ? de : null, study_site_id: site }]), "doc");
  }

  browser = await chromium.launch({ channel: "chrome" });
  const errors = [];
  const adminCtx = await browser.newContext({ viewport: { width: 1500, height: 1000 } });
  page = await signIn(adminCtx, adminEmail);
  page.on("pageerror", (e) => errors.push(e.message));
  await openPanel(page, "CRO & site access");
  await page.getByText(`Site access · ${studyCode}`).waitFor({ timeout: 30000 });
  await page.getByRole("button", { name: `Change site access for ${craEmail}` }).click();
  await page.getByRole("group", { name: `Site access for ${craEmail}` }).getByText("101 · Clinic 101").click();
  await page.getByLabel("Reason for the site access change").fill("Monitors site 101 only");
  await page.getByRole("button", { name: "Save site access" }).click();
  await page.getByText(`${craEmail}: 1 site(s).`).waitFor({ timeout: 15000 });
  await page.getByText("Sites 101").waitFor({ timeout: 15000 });
  check(true, "administrator limits the CRA to site 101");
  await page.screenshot({ path: shot("admin"), fullPage: true });

  const craCtx = await browser.newContext({ viewport: { width: 1500, height: 1000 } });
  page = await signIn(craCtx, craEmail);
  page.on("pageerror", (e) => errors.push(e.message));
  await openPanel(page, "TMF Navigator");
  await page.getByText(`Visit log 101 ${run}`).first().waitFor({ timeout: 30000 });
  check(await page.getByText(`Protocol ${run}`).first().isVisible(), "the CRA sees study-level documents");
  check(await page.getByText(`Visit log 102 ${run}`).count() === 0, "the CRA does not see site 102's document");
  await page.screenshot({ path: shot("cra"), fullPage: true });
  check(errors.length === 0, `no page errors ${JSON.stringify(errors)}`);
} catch (e) {
  failures.push(e.message.split("\n")[0]);
  console.log(`FAIL ${e.message}`);
  if (page) await page.screenshot({ path: shot("error"), fullPage: true }).catch(() => {});
} finally {
  if (browser) await browser.close().catch(() => {});
  for (const id of userIds) await svc.from("user_roles").update({ is_active: false }).eq("user_id", id);
  console.log("cleaned up");
  if (failures.length) { console.log(`\n${failures.length} FAILED`); process.exitCode = 1; } else console.log("\nALL PASSED");
}
