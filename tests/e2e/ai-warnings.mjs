// End-to-end Fix 6 (docs/fix6-plan.md): how Document Intake shows an AI record-type result. Real browser, DEV
// Supabase only. No model calls: classification is switched off and its results are written as stored
// recommendations, which is exactly what the page reads.
// Usage: start `next dev -p 3100` with .env.dev loaded, then: node tests/e2e/ai-warnings.mjs
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { chromium } from "playwright";
import { openPanel } from "./lib/nav.mjs";
process.loadEnvFile(".env.dev");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL, anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!url.includes("ikjusswwskrkjwxovgza")) throw new Error("not dev");
const svc = createClient(url, process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const run = randomUUID().slice(0, 8);
const studyCode = `E2AW-${run}`;
const email = `e2e-${run}@example.test`, password = `Pw-${randomUUID()}`;
const shot = (n) => `test-screenshots/e2e-ai-warnings-${n}.png`;
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
let orgId, userId, browser, page;

async function pdfFile(name, text) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  pdf.addPage([600, 800]).drawText(text, { x: 30, y: 760, size: 10, font });
  const file = join(tmpdir(), name);
  await writeFile(file, await pdf.save());
  return file;
}

try {
  const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-${run}`, type: "Sponsor" }]).select("id").single(), "org").data.id;
  userId = must(await svc.auth.admin.createUser({ email, password, email_confirm: true }), "user").data.user.id;
  must(await svc.from("user_roles").insert([{ user_id: userId, org_id: orgId, role: "Sponsor Admin", email, full_name: "Ada Admin", is_active: true }]), "role");
  const studyUuid = must(await svc.from("studies").insert([{ org_id: orgId, user_id: userId, study_id: studyCode, status: "Active", protocol: "E2E", phase: "Phase II", sponsor: "E2E" }]).select("id").single(), "study").data.id;
  const userDb = createClient(url, anon, { auth: { persistSession: false } });
  await userDb.auth.signInWithPassword({ email, password });
  must(await userDb.rpc("seed_study_tmf_config", { p_study_code: studyCode }), "seed");
  must(await userDb.from("ai_settings").insert([
    { org_id: orgId, feature: "classification", enabled: false, change_reason: "e2e: no paid model calls" },
    { org_id: orgId, feature: "metadata_extraction", enabled: true, change_reason: "e2e: AI box visible" }]), "ai settings");
  const arts = must(await svc.from("tmf_config").select("artifact_num, artifact_name").eq("study_id", studyCode).eq("type", "artifact").eq("is_enabled", true)
    .order("artifact_num").limit(3), "artifacts").data;
  const [top, other, guess] = arts;

  // Stores a classification result for the newest intake item with this file name, as the server would.
  const storeRec = async (fileName, output, confidence, evidence) => {
    const item = must(await svc.from("intake_items").select("id, file_hash").eq("study_id", studyUuid).eq("file_name", fileName).single(), "item").data;
    must(await svc.from("ai_recommendations").insert([{ org_id: orgId, study_id: studyUuid, feature: "classification", intake_item_id: item.id, file_hash: item.file_hash,
      model: "claude-opus-5-5", model_version: "e2e", prompt_version: "classify-v3", config: {}, confidence, output, evidence, requested_by: userId }]), "rec");
    return item.id;
  };
  const brief = (a, confidence) => ({ artifact_num: a.artifact_num, artifact_name: a.artifact_name, confidence, reason: "e2e" });

  browser = await chromium.launch({ channel: "chrome" });
  page = await (await browser.newContext({ viewport: { width: 1500, height: 1000 } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });
  await page.goto("http://localhost:3100/platform", { waitUntil: "networkidle", timeout: 120000 });
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', password);
  await page.getByRole("button", { name: "Log in" }).click();

  const receive = async (name, text) => {
    await openPanel(page, "Document Intake");
    await page.getByText("Drop files here or click to choose").waitFor({ timeout: 60000 });
    await page.locator('input[type="file"]').first().setInputFiles(await pdfFile(name, text));
    // "Receiving <name>…" shows the name before the item exists, so wait for the stored item itself.
    for (let i = 0; i < 60; i++) {
      const { data } = await svc.from("intake_items").select("id").eq("study_id", studyUuid).eq("file_name", name);
      if (data?.length) break;
      await new Promise((r) => setTimeout(r, 1000));
    }
  };
  const reopen = async (name) => {
    await page.reload({ waitUntil: "networkidle" });
    await openPanel(page, "Document Intake");
    await page.getByText(name).first().waitFor({ timeout: 60000 });
  };
  const artifactBox = () => page.locator("label", { hasText: "TMF artifact" }).locator("select").first();

  // 1. 70 % or more: the box is filled in, with the purple label; changing it removes the label.
  const a = `e2e-prefill-${run}.pdf`;
  await receive(a, "Clinical study protocol TX-301 version 2.0.");
  await storeRec(a, { outcome: "prefill", is_trial_record: true, overall_reason: "A study protocol", suggestions: [brief(top, 91)], low_confidence_guesses: [] }, 91, []);
  await reopen(a);
  await page.getByText("Filled by AI: 91%. Check before filing.").waitFor({ timeout: 30000 });
  check(await artifactBox().inputValue() === top.artifact_num, "70 %+: artifact box filled with the top record type");
  check(await page.getByText(`1. ${top.artifact_num} ${top.artifact_name}`).locator("xpath=../..").getByRole("button", { name: "Use", exact: true }).count() === 1,
    "70 %+: the suggestion still has its Use button");
  await page.screenshot({ path: shot("1-prefill"), fullPage: true });
  await artifactBox().selectOption(other.artifact_num);
  check(!(await page.getByText(/Filled by AI/).isVisible()), "label gone once the person changes the artifact");
  await page.getByRole("button", { name: "Reject" }).first().click();
  await page.getByLabel("Reason for rejecting (required)").fill("e2e: done with this one");
  await page.getByRole("button", { name: "Confirm reject" }).click();
  await page.getByText(a).first().waitFor({ state: "detached", timeout: 30000 });

  // 2. Not a trial record: red note, guesses behind a link, filing waits for a 10+ character reason.
  const b = `e2e-lesson-${run}.pdf`;
  await receive(b, "Grade 4 English Grammar | Nepal | Teacher-ready plan");
  const bId = await storeRec(b, { outcome: "not_trial_record", is_trial_record: false, overall_reason: "A school lesson plan with no study context.",
    suggestions: [], low_confidence_guesses: [brief(guess, 8)] }, null, [{ page: 1, quote: "Grade 4 English Grammar" }]);
  await reopen(b);
  await page.getByText("Record type: not a clinical trial record").waitFor({ timeout: 30000 });
  check(await page.getByText("A school lesson plan with no study context.").isVisible(), "red note shows the AI's reason");
  check(await artifactBox().inputValue() === "", "red: artifact box left empty");
  check(await page.getByRole("button", { name: "Use" }).count() === 0, "red: no artifact shown before opening the guesses");
  await page.getByRole("button", { name: "Show the AI's guesses (1)" }).click();
  check(await page.getByText(`${guess.artifact_num} ${guess.artifact_name}`).isVisible(), "guesses open behind the link");
  await page.getByRole("button", { name: "Use" }).click();
  check(await artifactBox().inputValue() === guess.artifact_num, "Use on a guess sets the artifact");
  const fileBtn = page.getByRole("button", { name: "File to TMF" });
  const reason = page.getByLabel(/Why are you filing this\?/);
  await reason.waitFor({ timeout: 10000 });
  check(await fileBtn.isDisabled(), "File to TMF waits for the reason");
  await reason.fill("too short");
  check(await fileBtn.isDisabled(), "a reason under 10 characters is not enough");
  await page.screenshot({ path: shot("2-red"), fullPage: true });
  await reason.fill("Site training slides used for this study");
  const titleBox = page.locator("label", { hasText: /^Title/ }).locator("input").first();
  if (!(await titleBox.inputValue())) await titleBox.fill("Training slides");
  check(await fileBtn.isEnabled(), "File to TMF enabled with a reason");
  await fileBtn.click();
  await page.getByText(`${b} was filed to the TMF as a Draft.`).waitFor({ timeout: 60000 });
  const rec = must(await svc.from("ai_recommendations").select("status, decision_note").eq("intake_item_id", bId).single(), "decision").data;
  check(rec.status === "modified" && rec.decision_note === "Filed against the AI warning: Site training slides used for this study", `reason saved with the AI decision ${JSON.stringify(rec)}`);
  check(errors.length === 0, `no page errors ${JSON.stringify(errors)}`);
} catch (e) {
  failures.push(e.message.split("\n")[0]);
  console.log(`FAIL ${e.message}`);
  if (page) await page.screenshot({ path: shot("error") }).catch(() => {});
} finally {
  if (browser) await browser.close().catch(() => {});
  if (orgId) await svc.from("ai_settings").delete().eq("org_id", orgId);
  if (userId) await svc.from("user_roles").update({ is_active: false }).eq("user_id", userId);
  console.log("cleaned up");
  if (failures.length) { console.log(`\n${failures.length} FAILED`); process.exitCode = 1; } else console.log("\nALL PASSED");
}
