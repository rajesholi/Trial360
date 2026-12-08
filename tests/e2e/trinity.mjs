// End-to-end Trinity (Part 42c): real browser, DEV Supabase only. A TMF Lead opens /trinity, sees the study band,
// starts a chat and asks a question (an answer with proof when the server has an AI key, otherwise a clear error),
// adds and removes a Study Vault file with a reason, and sees the inspection question bank. A proof link opens the
// record in the platform viewer (?doc=).
// Usage: start `next dev -p 3100` with .env.dev loaded (SUPABASE_SERVICE_ROLE_KEY=$DEV_SUPABASE_SERVICE_ROLE_KEY), then: node tests/e2e/trinity.mjs
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";
process.loadEnvFile(".env.dev");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!url.includes("ikjusswwskrkjwxovgza")) throw new Error("not dev");
const svc = createClient(url, process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const run = randomUUID().slice(0, 8);
const base = "http://localhost:3100";
const shot = (n) => `test-screenshots/e2e-trinity-${n}.png`;
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
const email = `e2e-${run}-lead@example.test`;
const password = `Pw-${randomUUID()}`;
const code = `E2E-${run}`;
let orgId, userId, studyId, docId, browser;

try {
  const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data; };
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-${run}-sponsor`, type: "Sponsor" }]).select("id").single(), "org").id;
  userId = must(await svc.auth.admin.createUser({ email, password, email_confirm: true }), "user").user.id;
  must(await svc.from("user_roles").insert([{ user_id: userId, org_id: orgId, role: "TMF Lead", email, is_active: true }]), "role");
  studyId = must(await svc.from("studies").insert([{ org_id: orgId, user_id: userId, study_id: code, status: "Startup" }]).select("id").single(), "study").id;
  must(await svc.from("study_members").insert([{ org_id: orgId, study_id: code, user_id: userId, email, role: "TMF Lead", is_active: true }]), "member");
  docId = must(await svc.from("documents").insert([{ org_id: orgId, user_id: userId, study_id: code, artifact_name: "Monitoring Plan", artifact_num: "05.02.01", status: "Draft" }]).select("id").single(), "document").id;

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

  // Trinity opens on the study it is launched from; there is no study switcher.
  await page.goto(`${base}/trinity`, { waitUntil: "networkidle", timeout: 180000 });
  await page.getByText("Open Trinity from a study").waitFor({ timeout: 90000 });
  check(true, "no study given: asks to open Trinity from a study");
  await page.goto(`${base}/trinity?study=00000000-0000-0000-0000-000000000000`, { waitUntil: "networkidle", timeout: 180000 });
  await page.getByText("Open Trinity from a study").waitFor({ timeout: 90000 });
  check(true, "a study the user can't open: same message, nothing shown");
  await page.goto(`${base}/platform/studies/${studyId}/dashboard`, { waitUntil: "networkidle", timeout: 180000 });
  await page.getByRole("link", { name: "AI Specialist" }).click();
  await page.getByText("AI TMF specialist").waitFor({ timeout: 90000 });
  check(new URL(page.url()).searchParams.get("study") === studyId, "AI Specialist opens Trinity on the current study");
  check(await page.getByTestId("trinity-study").innerText().then((t) => t.includes(code)), "band: the study is shown as a fixed label");
  check(await page.locator("select").count() === 0, "band: no study switcher");
  await page.getByText(/^Completeness/).first().waitFor({ timeout: 60000 });
  check(await page.getByText(/AI left this month/).waitFor({ timeout: 30000 }).then(() => true, () => false), "band: monthly AI budget shown");
  check(await page.getByText("No inspection simulation yet").isVisible(), "band: no simulation yet");

  // Chat
  await page.getByText(`Ask Trinity about ${code}`).waitFor({ timeout: 60000 });
  check(await page.getByRole("button", { name: /What is still missing/ }).isVisible(), "chat: suggested questions on a new chat");
  await page.waitForTimeout(2000);
  const { count: before } = await svc.from("trinity_chats").select("id", { count: "exact", head: true }).eq("org_id", orgId);
  check(before === 0, "chat: opening the page creates no empty chat");
  await page.screenshot({ path: shot("chat-empty") });
  await page.getByPlaceholder(/Ask about/).fill("Is the monitoring plan Final?");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  const answered = page.getByText(/Trinity AI answers from TMF data/);
  const failed = page.locator('[role="alert"]:not(#__next-route-announcer__)').filter({ hasText: /\S/ });
  await Promise.race([answered.first().waitFor({ timeout: 180000 }), failed.first().waitFor({ timeout: 180000 })]);
  if (await answered.first().isVisible()) {
    check(true, "chat: Trinity answered with the AI label");
    check(await page.getByText("Is the monitoring plan Final?", { exact: true }).first().isVisible(), "chat: the question is kept");
  } else {
    const msg = await failed.first().innerText();
    console.log(`INFO chat: no AI answer on this server (${msg.trim()}) — expected without an Anthropic key`);
    check(await page.getByPlaceholder(/Ask about/).inputValue() === "Is the monitoring plan Final?", "chat: on error the question is put back in the box");
  }
  check(await page.getByText(/New conversation|Is the monitoring plan Final\?/).first().isVisible(), "chat: the first question created a chat in the list");
  await page.screenshot({ path: shot("chat-asked") });

  // Study Vault: add a text file, then remove it with a reason.
  await page.getByRole("button", { name: "Study Vault" }).click();
  await page.getByText("The vault is empty").waitFor({ timeout: 60000 });
  const file = `test-screenshots/e2e-trinity-${run}-plan.txt`;
  writeFileSync(file, `Monitoring plan ${run}: on-site visits every 6 weeks.`);
  await page.locator("select").first().selectOption("Monitoring Plan");
  await page.locator('input[type="file"]').setInputFiles(file);
  check(await page.getByText(/What happens next: the server checks/).isVisible(), "vault: what happens next before upload");
  await page.getByRole("button", { name: "Add to vault" }).click();
  await page.getByText(/added to the Study Vault\. Trinity can read its text\./).waitFor({ timeout: 60000 });
  check(true, "vault: file added and its text read by the server");
  check(await page.getByText(/Monitoring Plan · /).isVisible(), "vault: listed with type and uploader");
  await page.screenshot({ path: shot("vault") });
  await page.getByRole("button", { name: "Remove" }).click();
  const confirm = page.getByRole("dialog").getByRole("button", { name: "Remove" });
  check(await confirm.isDisabled(), "vault: remove needs a reason");
  await page.getByRole("dialog").locator("textarea").fill("Superseded by v2");
  await confirm.click();
  await page.getByText("The vault is empty").waitFor({ timeout: 60000 });
  const { data: v } = await svc.from("study_vault").select("is_active, removal_reason, removed_by").eq("org_id", orgId).single();
  check(v.is_active === false && v.removal_reason === "Superseded by v2" && v.removed_by === userId, "vault: soft removal with reason and remover stamped");

  // Inspection
  await page.getByRole("button", { name: "Inspection simulation" }).click();
  await page.getByText("No simulation has been run yet").waitFor({ timeout: 60000 });
  check(await page.getByRole("button", { name: "Run simulation" }).isEnabled(), "inspection: a TMF Lead can run a simulation");
  await page.getByRole("button", { name: /^Questions/ }).click();
  await page.getByText(/Does the TMF index match/).waitFor({ timeout: 60000 });
  check(await page.getByRole("button", { name: /^Questions\s*38$/ }).isVisible(), "inspection: 38 default questions");
  await page.screenshot({ path: shot("inspection") });

  // Proof link target: the platform opens one record from ?doc=.
  await page.goto(`${base}/platform/studies/${studyId}/navigator?doc=${docId}`, { waitUntil: "networkidle", timeout: 180000 });
  await page.waitForTimeout(4000);
  check(await page.getByText("Monitoring Plan").first().isVisible(), "deep link: ?doc= opens the record viewer");
  await page.screenshot({ path: shot("deeplink") });
  check(errors.length === 0, `no page errors${errors.length ? ": " + errors.join(" | ") : ""}`);
} catch (e) {
  check(false, `run: ${e.message.split("\n")[0]}`);
} finally {
  await browser?.close();
  if (orgId) {
    for (const t of ["study_vault", "trinity_chats", "inspection_questions", "study_identity"]) await svc.from(t).delete().eq("org_id", orgId);
    for (const t of ["trinity_feedback", "study_members", "user_roles"]) await svc.from(t).delete().eq("org_id", orgId);
    if (docId) await svc.from("documents").delete().eq("id", docId);
    if (studyId) await svc.from("studies").delete().eq("id", studyId);
  }
  if (userId) await svc.auth.admin.deleteUser(userId);
  if (orgId) await svc.from("organizations").delete().eq("id", orgId);
}
console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL PASS");
process.exit(failures.length ? 1 : 0);
