// End-to-end ISF Phase 4 (docs/isf/plan.md): the coordinator switches AI filing suggestions on in Settings, drops two
// files into File records, the real model suggests placeholders (an IRB approval letter -> zone 05; a grammar lesson ->
// flagged), the flagged one needs a reason, both are filed and the decisions are logged. Calls the real AI service
// twice (a few cents). DEV Supabase only.
// Usage: start `next dev -p 3100` with .env.dev loaded, then: node tests/e2e/isf-ai.mjs
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";
process.loadEnvFile(".env.dev");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!url.includes("ikjusswwskrkjwxovgza")) throw new Error("not dev");
const svc = createClient(url, process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const BASE = "http://localhost:3100";
const run = randomUUID().slice(0, 8);
const coord = { email: `e2e-isfai-${run}@example.test`, password: `Pw-${randomUUID()}` };
mkdirSync("test-screenshots", { recursive: true });
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
const dir = `${process.env.TEMP ?? "."}/isf-ai-${run}`;
mkdirSync(dir, { recursive: true });
const irb = `${dir}/irb-approval.txt`, lesson = `${dir}/grammar-lesson.txt`;
writeFileSync(irb, `Riverside Institutional Review Board\nIRB approval letter\nDate: 2026-10-01\nProtocol: E2AI-${run} Phase II study of drug X in adults with asthma\n` +
  "Principal Investigator: Dr Pat Lee, Site 101\nThe IRB reviewed and APPROVED the protocol version 2.0 and the informed consent form version 3.0 at its convened meeting on 2026-09-28.\n" +
  "Approval expires on 2027-09-27. Continuing review is required before that date.\nSigned: Chair, Riverside IRB\n");
writeFileSync(lesson, "Grade 4 English: using commas in a list.\nExercise 1: Add commas: I bought apples pears and grapes.\nExercise 2: Write three sentences about your weekend.\n");
let orgId, siteId, studyId, userId, browser;

try {
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-isfai-${run}`, type: "Site" }]).select("id").single(), "org").data.id;
  userId = must(await svc.auth.admin.createUser({ email: coord.email, password: coord.password, email_confirm: true }), "user").data.user.id;
  must(await svc.from("user_roles").insert([{ user_id: userId, org_id: orgId, role: "Site Coordinator", email: coord.email, full_name: "Casey Coord", is_active: true }]), "role");
  studyId = must(await svc.from("studies").insert([{ org_id: orgId, user_id: userId, study_id: `E2AI-${run}`, status: "Active", protocol: "ISF AI", phase: "Phase II", sponsor: "E2E" }]).select("id").single(), "study").data.id;
  siteId = must(await svc.from("sites").insert([{ org_id: orgId, site_name: `E2E AI ${run}`, site_code: "101", pi_name: "Dr Pat Lee", status: "Active" }]).select("id").single(), "site").data.id;
  must(await svc.from("site_studies").insert([{ site_id: siteId, study_id: studyId, org_id: orgId, status: "Active" }]), "site study");

  browser = await chromium.launch({ channel: "chrome" });
  const page = await (await browser.newContext({ viewport: { width: 1500, height: 1000 } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });
  await page.goto(`${BASE}/site360/login`, { waitUntil: "networkidle", timeout: 120000 });
  await page.fill('input[type="email"]', coord.email);
  await page.fill('input[type="password"]', coord.password);
  await page.getByRole("button", { name: /sign in/i }).first().click();
  await page.waitForURL(/\/site360(\/)?$/, { timeout: 60000 }).catch(() => {});
  await page.goto(`${BASE}/site360/isf`, { waitUntil: "networkidle", timeout: 120000 });
  await page.getByRole("button", { name: "Start the ISF" }).click();
  await page.getByRole("navigation", { name: "Zones" }).waitFor({ timeout: 60000 });

  // Settings: switch on, with a reason.
  await page.getByRole("button", { name: /Settings/ }).click();
  check(await page.getByText("Files are sent to the AI service").isVisible(), "privacy notice shown before switching on");
  await page.getByRole("button", { name: "Switch on…" }).click();
  const sw = page.locator('div[role="dialog"][aria-label="Switch on AI filing suggestions"]');
  await sw.locator("textarea").fill("E2E pilot of AI filing");
  await sw.getByRole("button", { name: "Switch on" }).click();
  await sw.waitFor({ state: "detached", timeout: 30000 });
  const setting = must(await svc.from("isf_ai_settings").select("filing_suggestions, updated_by").eq("site_id", siteId).single(), "setting").data;
  check(setting.filing_suggestions === true && setting.updated_by === userId, "switch saved with the coordinator as the person who changed it");

  // File records with AI.
  await page.getByRole("button", { name: /ISF Index/ }).click();
  await page.getByRole("button", { name: "File records…" }).click();
  const dlg = page.locator('div[role="dialog"][aria-label="File records"]');
  await dlg.getByLabel("Files").setInputFiles([irb, lesson]);
  await dlg.getByText("Ready", { exact: true }).nth(1).waitFor({ timeout: 180000 });
  await page.screenshot({ path: "test-screenshots/e2e-isf-ai-1-suggestions.png" });

  const sug = must(await svc.from("isf_ai_suggestions").select("id, outcome, suggestions, receipt_id, model, prompt_version").eq("site_id", siteId), "suggestions").data;
  const irbReceipt = must(await svc.from("isf_upload_receipts").select("id").eq("site_id", siteId).eq("file_name", "irb-approval.txt").single(), "receipt").data.id;
  const irbSug = sug.find((s) => s.receipt_id === irbReceipt);
  const lessonSug = sug.find((s) => s.receipt_id !== irbReceipt);
  check(sug.length === 2 && sug.every((s) => s.prompt_version === "isf-file-v1"), `both files read by the AI (${sug.map((s) => s.outcome).join(", ")}; ${sug[0]?.model})`);
  check(!!irbSug && ["prefill", "suggest"].includes(irbSug.outcome) && irbSug.suggestions[0].subartifact_code.startsWith("ISF_05."), `IRB letter suggested in zone 05 (${irbSug?.suggestions?.[0]?.subartifact_code} ${irbSug?.suggestions?.[0]?.confidence}%)`);
  check(!!lessonSug && ["not_trial_record", "no_clear_match"].includes(lessonSug.outcome), `grammar lesson flagged (${lessonSug?.outcome})`);

  // IRB row: make sure a placeholder is chosen (pre-selected at >= 70%, else pick the first suggestion).
  const irbSelect = dlg.getByLabel("Placeholder for irb-approval.txt");
  if (!(await irbSelect.inputValue())) await dlg.locator("tr", { hasText: "irb-approval.txt" }).locator("button", { hasText: "%" }).first().click();
  check(!!(await irbSelect.inputValue()), "IRB letter has a placeholder (pre-selected or picked from the AI's choices)");
  // Lesson row: choose the file-note placeholder; the reason box appears and is required.
  const lessonSelect = dlg.getByLabel("Placeholder for grammar-lesson.txt");
  const fileNoteValue = await lessonSelect.locator("option", { hasText: "ISF_14.02.01-01" }).getAttribute("value");
  await lessonSelect.selectOption(fileNoteValue);
  if (lessonSug?.outcome === "not_trial_record") {
    check(await dlg.getByText("Say why you file it here (10+ characters)").isVisible(), "filing a flagged file waits for a reason");
    await dlg.getByLabel("Reason for grammar-lesson.txt").fill("Kept as a file note for the training binder");
  }
  await dlg.getByRole("button", { name: /^File 2 records$/ }).click();
  await dlg.getByText("2 records filed as Draft.").waitFor({ timeout: 60000 });
  await page.screenshot({ path: "test-screenshots/e2e-isf-ai-2-filed.png" });

  const decided = must(await svc.from("isf_ai_suggestions").select("receipt_id, decision, record_id, override_reason").eq("site_id", siteId), "decided").data;
  check(decided.every((d) => d.record_id && ["accepted", "changed"].includes(d.decision)), `both suggestions settled with the filed record (${decided.map((d) => d.decision).join(", ")})`);
  if (lessonSug?.outcome === "not_trial_record") check(decided.find((d) => d.receipt_id !== irbReceipt)?.override_reason === "Kept as a file note for the training binder", "the reason is stored with the decision");
  const docs = must(await svc.from("isf_documents").select("status, subartifact_code").eq("site_id", siteId), "docs").data;
  check(docs.length === 2 && docs.every((d) => d.status === "Draft"), "two Draft records filed");
  check(errors.length === 0, `no page errors or browser dialogs ${JSON.stringify(errors)}`);
} catch (e) {
  failures.push(e.message.split("\n")[0]);
  console.log(`FAIL ${e.message}`);
  for (const ctx of browser?.contexts() ?? []) for (const pg of ctx.pages()) await pg.screenshot({ path: "test-screenshots/e2e-isf-ai-error.png" }).catch(() => {});
} finally {
  if (browser) await browser.close().catch(() => {});
  if (userId) await svc.from("user_roles").update({ is_active: false }).eq("user_id", userId);
  const { data } = await svc.from("isf_upload_receipts").select("path").eq("site_id", siteId ?? "00000000-0000-0000-0000-000000000000");
  if (data?.length) await svc.storage.from("isf-documents").remove(data.map((x) => x.path));
  console.log("cleaned up");
  if (failures.length) { console.log(`\n${failures.length} FAILED`); process.exitCode = 1; } else console.log("\nALL PASSED");
}
