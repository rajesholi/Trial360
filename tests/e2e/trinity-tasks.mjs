// Part 63a e2e: the Trinity Tasks tab. No model call: the test saves a run and two proposals as the server would,
// then a person reviews them: switched-off state, remove a record and edit the message, confirm (creates the real
// document request, once), reject with a reason. Starting a run needs the real model (AI eval, with an API key).
// Run: next dev -p 3100 with .env.dev, then node tests/e2e/trinity-tasks.mjs
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";
process.loadEnvFile(".env.dev");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL, anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!url.includes("ikjusswwskrkjwxovgza")) throw new Error("not dev");
const svc = createClient(url, process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const run = randomUUID().slice(0, 8);
const email = `e2e-${run}@example.test`, password = `Pw-${randomUUID()}`;
const shot = (n) => `test-screenshots/e2e-trinity-tasks-${n}.png`;
let orgId, userId, partyId, studyUuid, studyCode = `E2T-${run}`, page, browser;
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };

try {
  const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
  orgId = (await svc.from("organizations").insert([{ name: `e2e-${run}`, type: "Sponsor" }]).select("id").single()).data.id;
  userId = (await svc.auth.admin.createUser({ email, password, email_confirm: true })).data.user.id;
  must(await svc.from("user_roles").insert([{ user_id: userId, org_id: orgId, role: "TMF Lead", email, full_name: "E2E Lead", is_active: true }]), "user_roles");
  studyUuid = must(await svc.from("studies").insert([{ org_id: orgId, user_id: userId, study_id: studyCode, status: "Startup", protocol: "E2E", phase: "Phase II", sponsor: "E2E" }]).select("id").single(), "studies").data.id;
  const userDb = createClient(url, anon, { auth: { persistSession: false } });
  await userDb.auth.signInWithPassword({ email, password });
  must(await userDb.rpc("seed_study_tmf_config", { p_study_code: studyCode }), "seed");
  partyId = must(await svc.from("parties").insert([{ org_id: orgId, party_type: "site", name: `Site ${run}` }]).select("id").single(), "party").data.id;
  const countryId = must(await svc.from("study_countries").insert([{ org_id: orgId, study_id: studyUuid, country_code: "US" }]).select("id").single(), "country").data.id;
  const siteId = must(await svc.from("study_sites").insert([{ org_id: orgId, study_id: studyUuid, study_country_id: countryId, site_number: "101", site_party_id: partyId, display_name: "Boston" }]).select("id").single(), "site").data.id;
  const ph = async (title) => must(await svc.from("placeholders").insert([{ org_id: orgId, study_id: studyUuid, artifact_num: "05.02.04", artifact_name: "Principal Investigator Curriculum Vitae", level: "site", study_country_id: countryId, study_site_id: siteId, title, due_date: "2026-01-15" }]).select("id").single(), "placeholder").data.id;
  const cv = await ph("PI CV site 101"), irb = await ph("IRB approval site 101");
  const dana = must(await svc.from("persons").insert([{ org_id: orgId, given_name: "Dana", family_name: "Coordinator", email: `dana-${run}@example.test` }]).select("id").single(), "person").data.id;
  const runId = must(await svc.from("trinity_agent_runs").insert([{ org_id: orgId, study_id: studyUuid, user_id: userId, skill: "chase_missing_documents", input: {}, prompt_version: "trinity-agent-v1" }]).select("id").single(), "run").data.id;
  must(await svc.from("trinity_agent_runs").update({ status: "completed", summary: "I proposed two requests to Dana.", proposals_count: 2 }).eq("id", runId), "close run");
  const payload = (ids, msg) => ({ person_id: dana, person_name: "Dana Coordinator", placeholder_ids: ids, records: ids.map((id) => ({ id, label: id === cv ? "PI CV site 101" : "IRB approval site 101", site: "101" })), message: msg });
  must(await svc.from("trinity_proposals").insert([
    { run_id: runId, org_id: orgId, study_id: studyUuid, skill: "chase_missing_documents", action_type: "document_request", title: "Request 2 documents from Dana Coordinator", rationale: "Dana is the coordinator at site 101.", proposed_payload: payload([cv, irb], "Hello Dana, please send these two documents before the visit.") },
  ]), "proposal");

  browser = await chromium.launch({ channel: "chrome" });
  page = await (await browser.newContext({ viewport: { width: 1400, height: 950 } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });
  await page.goto("http://localhost:3100/platform", { waitUntil: "networkidle", timeout: 120000 });
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', password);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.getByRole("button", { name: "TMF Navigator" }).waitFor({ timeout: 60000 });

  await page.goto(`http://localhost:3100/trinity?study=${studyUuid}`, { waitUntil: "networkidle", timeout: 120000 });
  await page.getByRole("button", { name: "Tasks" }).click();
  await page.getByText("Trinity tasks are switched off").waitFor({ timeout: 30000 });
  check(true, "off: explains the switch and that nothing is sent without a person");

  must(await svc.from("ai_settings").upsert([{ org_id: orgId, feature: "trinity_agent", enabled: true, change_reason: "e2e" }], { onConflict: "org_id,feature" }), "switch on");
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Tasks" }).click();
  await page.getByText("Request 2 documents from Dana Coordinator").waitFor({ timeout: 30000 });
  check(await page.getByText("Prepared by Trinity (AI). Check before confirming").isVisible(), "proposal: labelled as AI, check before confirming");
  check(await page.getByText("What happens next:").first().isVisible(), "start card: what-happens-next shown");
  await page.screenshot({ path: shot("1-review"), fullPage: true });

  await page.getByLabel("PI CV site 101").uncheck();
  await page.locator("textarea").first().fill("Hi Dana, only the IRB approval letter please. Thank you.");
  await page.getByRole("button", { name: "Confirm with my edits" }).click();
  await page.getByRole("dialog", { name: "Send this request?" }).getByRole("button", { name: "Confirm and send" }).click();
  await page.getByText(/Request recorded for Dana Coordinator|Request sent to Dana Coordinator/).waitFor({ timeout: 30000 });
  check(true, "confirm: done, with the email outcome shown");
  const { data: reqs } = await svc.from("document_requests").select("proposal_id, message, document_request_items(placeholder_id)").eq("org_id", orgId);
  check(reqs.length === 1 && reqs[0].document_request_items.length === 1 && reqs[0].document_request_items[0].placeholder_id === irb && reqs[0].message.startsWith("Hi Dana, only the IRB"), "database: one request, only the kept record, edited message");
  await page.getByText("Confirmed and done").waitFor({ timeout: 30000 });
  check(true, "history: confirmed proposal listed");

  // A second proposal to reject (inserted as the server would).
  must(await svc.from("trinity_proposals").insert([{ run_id: runId, org_id: orgId, study_id: studyUuid, skill: "chase_missing_documents", action_type: "document_request", title: "Request 1 document from Dana Coordinator", rationale: "Follow-up.", proposed_payload: payload([cv], "Hello Dana, please send the PI CV.") }]), "proposal 2");
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Tasks" }).click();
  await page.getByText("Request 1 document from Dana Coordinator").waitFor({ timeout: 30000 });
  await page.getByRole("button", { name: "Reject" }).click();
  const dlg = page.getByRole("dialog", { name: "Reject this proposal?" });
  check(await dlg.getByRole("button", { name: "Reject" }).isDisabled(), "reject: needs a reason");
  await dlg.locator("textarea").fill("Dana is on leave this week.");
  await dlg.getByRole("button", { name: "Reject" }).click();
  await page.getByText("Proposal rejected. Nothing was sent.").waitFor({ timeout: 30000 });
  check((await svc.from("document_requests").select("id").eq("org_id", orgId)).data.length === 1, "reject: nothing sent");
  await page.screenshot({ path: shot("2-history"), fullPage: true });
  check(errors.length === 0, `no page errors or dialogs (${errors.join("; ")})`);
} catch (e) {
  failures.push(e.message.split("\n")[0]);
  console.log(`FAIL ${e.message}`);
  if (page) await page.screenshot({ path: shot("error"), fullPage: true }).catch(() => {});
} finally {
  if (browser) await browser.close().catch(() => {});
  if (orgId) {
    const { data: reqs } = await svc.from("document_requests").select("id").eq("org_id", orgId);
    const ids = (reqs ?? []).map((r) => r.id);
    if (ids.length) { await svc.from("document_request_items").delete().in("request_id", ids); await svc.from("document_requests").delete().in("id", ids); }
    await svc.from("trinity_proposals").delete().eq("org_id", orgId);
    await svc.from("trinity_agent_runs").delete().eq("org_id", orgId);
    await svc.from("ai_settings").delete().eq("org_id", orgId);
    await svc.from("placeholders").delete().eq("org_id", orgId);
    await svc.from("persons").delete().eq("org_id", orgId);
    await svc.from("study_sites").delete().eq("org_id", orgId);
    await svc.from("study_countries").delete().eq("org_id", orgId);
    if (partyId) await svc.from("parties").delete().eq("id", partyId);
    await svc.from("tmf_config").delete().eq("org_id", orgId);
    await svc.from("studies").delete().eq("org_id", orgId);
    await svc.from("user_roles").delete().eq("org_id", orgId);
  }
  if (userId) await svc.auth.admin.deleteUser(userId);
  if (orgId) await svc.from("organizations").delete().eq("id", orgId);
  console.log("cleaned up");
  if (failures.length) { console.log(`\n${failures.length} FAILED`); process.exitCode = 1; } else console.log("\nALL PASSED");
}
