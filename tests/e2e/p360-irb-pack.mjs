// Part 54 (gate G7): IRB/ethics pack. Screenshots of every participant-facing Participant360 screen and message, in
// English and Spanish, on a phone-sized screen, with an index. Synthetic data on DEV only; everything is removed after.
// Usage: node tests/e2e/p360-irb-pack.mjs   (starts its own `next dev` on port 3100 with .env.dev)
// Output: test-screenshots/irb-pack/<lang>/NN-name.png, the email texts as HTML, and index.md
// Accessibility (gate G5): A11Y=1 node tests/e2e/p360-irb-pack.mjs also runs axe-core (WCAG 2.2 A/AA rules) on every
// screen and checks reflow at 320 px wide; findings go to test-screenshots/irb-pack/a11y.json and fail the run.
// Requirements (Participant360 URS, docs/participant360/validation/requirements.csv): PTP-29, PTP-35, PTP-44
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { createJiti } from "jiti";
import { chromium } from "playwright";
process.loadEnvFile(".env.dev");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!url.includes("ikjusswwskrkjwxovgza")) throw new Error("not dev");
const svc = createClient(url, process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const PORT = 3100;
const BASE = `http://localhost:${PORT}`;
const OUT = "test-screenshots/irb-pack";
const run = randomUUID().slice(0, 8);
const hours = (h) => new Date(Date.now() + h * 3600000).toISOString();
const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
const LANGS = ["en", "es"];
const TEXT = {
  en: { start: "Start", readAloud: "Read aloud", next: "Next", send: "Send my answers", yes: "Yes", messages: "Messages", settings: "Settings", activities: "Activities", answers: /My answers and corrections/, report: "Report a mistake", spanish: "Español" },
  es: { start: "Empezar", readAloud: "Leer en voz alta", next: "Siguiente", send: "Enviar mis respuestas", yes: "Sí", messages: "Mensajes", settings: "Ajustes", activities: "Actividades", answers: /Mis respuestas y correcciones/, report: "Informar un error", spanish: "Español" },
};
const index = { en: [], es: [] };
let orgId, siteId, studyId, instrumentId, versionId, adaptiveInstrumentId, adaptiveVersionId, server, browser;
const userIds = [], participantIds = [];
let failures = 0;
const A11Y = process.env.A11Y === "1";
const a11y = [];
const AXE_SRC = A11Y ? readFileSync("node_modules/axe-core/axe.min.js", "utf8") : "";

/** axe-core WCAG 2.2 A/AA scan plus a 320 px reflow check (WCAG 1.4.10) of the current screen. */
async function audit(page, lang, name) {
  if (!(await page.evaluate(() => !!window.axe))) await page.addScriptTag({ content: AXE_SRC });
  const res = await page.evaluate(() => window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] } }));
  const found = res.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.slice(0, 8).map((n) => {
    const d = n.any?.[0]?.data;
    return n.target.join(" ") + (d?.fgColor ? ` (${d.fgColor} on ${d.bgColor} = ${d.contrastRatio}:1, needs ${d.expectedContrastRatio})` : "");
  }) }));
  const vp = page.viewportSize();
  await page.setViewportSize({ width: 320, height: vp.height });
  await page.waitForTimeout(200);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const wide = overflow > 1 ? await page.evaluate(() => {
    const w = document.documentElement.clientWidth;
    return [...document.querySelectorAll("body *")].filter((e) => e.getBoundingClientRect().right > w + 1 && getComputedStyle(e).position !== "fixed")
      .filter((e) => ![...e.children].some((k) => k.getBoundingClientRect().right > w + 1)).slice(0, 6)
      .map((e) => `${e.tagName.toLowerCase()} [${e.getAttribute("style")?.slice(0, 80)}] "${(e.textContent || "").trim().slice(0, 40)}" right=${Math.round(e.getBoundingClientRect().right)}`);
  }) : [];
  await page.setViewportSize(vp);
  const docLang = await page.evaluate(() => document.querySelector("[lang]:not(html)")?.getAttribute("lang") || document.documentElement.lang);
  if (docLang !== lang) found.push({ id: "page-lang", impact: "serious", help: `Page language is "${docLang}", expected "${lang}" (WCAG 3.1.1)`, nodes: [] });
  if (overflow > 1) found.push({ id: "reflow-320", impact: "serious", help: `Scrolls sideways at 320 px by ${overflow} px (WCAG 1.4.10)`, nodes: wide });
  a11y.push({ lang, screen: name, violations: found });
  for (const v of found) { console.log(`A11Y ${lang}/${name}: [${v.impact}] ${v.id} ${v.help} ${v.nodes.join(" | ")}`); failures++; }
}

function startServer() {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, SUPABASE_SERVICE_ROLE_KEY: process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, PORT: String(PORT), RESEND_API_KEY: "" };
    server = spawn("npx", ["next", "dev", "-p", String(PORT)], { env, shell: true });
    const timer = setTimeout(() => reject(new Error("server start timeout")), 180000);
    server.stdout.on("data", (d) => { if (/Ready|ready in|Local:/i.test(String(d))) { clearTimeout(timer); resolve(); } });
    server.stderr.on("data", (d) => process.stderr.write(String(d).slice(0, 300)));
  });
}

async function snap(page, lang, name, what) {
  const n = String(index[lang].length + 1).padStart(2, "0");
  const file = `${n}-${name}.png`;
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/${lang}/${file}`, fullPage: true });
  index[lang].push({ file, what });
  if (A11Y) await audit(page, lang, name);
  console.log(`saved ${lang}/${file}`);
}

/** Answers the current question screen with synthetic values: Yes, pain 9 (meets the alert rule), moderate, 6.5 h. */
async function answer(page, lang) {
  const nine = page.getByRole("radio", { name: "9", exact: true });
  const radios = page.getByRole("radio");
  const box = page.locator("input[inputmode], textarea").first();
  if (await nine.count()) await nine.click();
  else if ((await radios.count()) === 2) await page.getByRole("radio", { name: TEXT[lang].yes, exact: true }).click();
  else if (await radios.count()) await radios.nth(2).click();
  else if (await box.count()) {
    const mode = await box.getAttribute("inputmode");
    await box.fill(mode === "decimal" ? (lang === "es" ? "6,5" : "6.5") : mode === "numeric" ? "9" : (lang === "es" ? "Dormí poco." : "Slept badly."));
  }
}

try {
  rmSync(OUT, { recursive: true, force: true }); // screenshots of an earlier run would mix with this one
  mkdirSync(`${OUT}/en`, { recursive: true });
  mkdirSync(`${OUT}/es`, { recursive: true });
  // Email texts exactly as the app builds them.
  const jiti = createJiti(import.meta.url, { alias: { "@": process.cwd() } });
  const remind = await jiti.import("../../lib/p360/reminderMail.ts");
  const invite = await jiti.import("../../lib/api/p360.ts");
  for (const lang of LANGS) {
    const inv = invite.inviteEmail({ lang, firstName: "Alex", link: `${BASE}/participant360/activate?token=sample`, expiresAt: hours(24 * 7) });
    const ready = remind.reminderEmail({ kind: "ready", lang, window_end: hours(6), time_zone: "America/Chicago" }, BASE);
    const closing = remind.reminderEmail({ kind: "closing", lang, window_end: hours(2), time_zone: "America/Chicago" }, BASE);
    for (const [name, e, what] of [["email-invite", inv, "Invitation email"], ["email-reminder-ready", ready, "Reminder email: entry ready"], ["email-reminder-closing", closing, "Reminder email: entry closing soon"]]) {
      writeFileSync(`${OUT}/${lang}/${name}.html`, `<!doctype html><meta charset="utf-8"><title>${e.subject}</title><p style="font-family:Arial;color:#555">Subject: <b>${e.subject}</b></p>${e.html}`);
      index[lang].push({ file: `${name}.html`, what: `${what} (subject: ${e.subject})` });
    }
  }

  // Synthetic study: the sample daily symptom diary (English and Spanish), one alert rule, reminders on.
  orgId = must(await svc.from("organizations").insert([{ name: `irb-pack-${run}`, type: "Site" }]).select("id").single(), "org").data.id;
  const pi = must(await svc.auth.admin.createUser({ email: `irb-pi-${run}@example.test`, password: `Pw-${randomUUID()}`, email_confirm: true }), "pi").data.user.id;
  userIds.push(pi);
  must(await svc.from("user_roles").insert([{ user_id: pi, org_id: orgId, role: "Investigator", email: `irb-pi-${run}@example.test`, full_name: "Dr Sample", is_active: true }]), "role");
  studyId = must(await svc.from("studies").insert([{ org_id: orgId, user_id: pi, study_id: `IRB-${run}`, status: "Active", protocol: "Sample", phase: "Phase II", sponsor: "Sample" }]).select("id").single(), "study").data.id;
  siteId = must(await svc.from("sites").insert([{ org_id: orgId, site_name: "Sample site", site_code: "101", pi_name: "Dr Sample", status: "Active" }]).select("id").single(), "site").data.id;
  instrumentId = must(await svc.from("instruments").insert([{ org_id: orgId, name: `Daily symptom diary ${run}` }]).select("id").single(), "instrument").data.id;
  versionId = must(await svc.from("instrument_versions").insert([{ instrument_id: instrumentId, version_label: "1" }]).select("id").single(), "version").data.id;
  const sample = JSON.parse(readFileSync("lib/p360/samples/daily-symptom-diary.json", "utf8"));
  must(await svc.rpc("p360_apply_questionnaire", { p_version: versionId, p_q: sample }), "questionnaire");
  must(await svc.from("instrument_versions").update({ status: "published", published_at: hours(-100), show_trend: true }).eq("id", versionId), "publish");
  // Part 60: the synthetic adaptive sample (not a validated measure), published with its parameters.
  adaptiveInstrumentId = must(await svc.from("instruments").insert([{ org_id: orgId, name: `Tiredness check ${run}` }]).select("id").single(), "adaptive instrument").data.id;
  adaptiveVersionId = must(await svc.from("instrument_versions").insert([{ instrument_id: adaptiveInstrumentId, version_label: "1" }]).select("id").single(), "adaptive version").data.id;
  must(await svc.rpc("p360_apply_questionnaire", { p_version: adaptiveVersionId, p_q: JSON.parse(readFileSync("lib/p360/samples/adaptive-tiredness.json", "utf8")) }), "adaptive questionnaire");
  must(await svc.from("instrument_versions").update({ status: "published", published_at: hours(-100),
    adaptive: JSON.parse(readFileSync("lib/p360/samples/adaptive-tiredness-params.json", "utf8")) }).eq("id", adaptiveVersionId), "adaptive publish");
  must(await svc.from("p360_alert_rules").insert([{ org_id: orgId, study_id: studyId, instrument_version_id: versionId, link_id: "worst_pain", operator: ">=", value: 8,
    level: "urgent", label: "Worst pain 8 or higher", add_reason: "IRB pack sample", created_by: pi }]), "alert rule");

  await startServer();
  browser = await chromium.launch({ channel: "chrome" });

  for (const lang of LANGS) {
    const T = TEXT[lang];
    const email = `irb-p-${lang}-${run}@example.test`, password = `Pw-${randomUUID()}`;
    const pid = must(await svc.from("participants").insert([{ org_id: orgId, study_id: studyId, site_id: siteId, participant_code: `S-${lang.toUpperCase()}-01`,
      full_name: lang === "es" ? "Ana Muestra" : "Alex Sample", email, status: "enrolled", enrolled_at: hours(-72), language_preference: lang }]).select("id").single(), "participant").data.id;
    participantIds.push(pid);
    const uid = must(await svc.auth.admin.createUser({ email, password, email_confirm: true }), "login").data.user.id;
    userIds.push(uid);
    must(await svc.from("p360_accounts").insert([{ org_id: orgId, participant_id: pid, auth_user_id: uid, status: "active", activated_at: hours(-71) }]), "account");
    // Windows: one answered yesterday (for "My answers"), one missed, one open now.
    const done = must(await svc.from("participant_activities").insert([{ participant_id: pid, study_id: studyId, instrument_version_id: versionId, activity_type: "diary",
      status: "completed", window_start: hours(-30), window_end: hours(-24), completed_at: hours(-29) }]).select("id").single(), "done").data.id;
    must(await svc.from("participant_responses").insert([{ participant_id: pid, activity_id: done, instrument_version_id: versionId,
      payload: { any_symptoms: true, worst_pain: 4, nausea: "mild", sleep_hours: 7 }, entered_at_device: hours(-29), received_at_server: hours(-29) }]), "response");
    must(await svc.from("participant_activities").insert([{ participant_id: pid, study_id: studyId, instrument_version_id: versionId, activity_type: "diary",
      status: "missing", window_start: hours(-54), window_end: hours(-48), missing_at: hours(-47) }]), "missed");
    const open = must(await svc.from("participant_activities").insert([{ participant_id: pid, study_id: studyId, instrument_version_id: versionId, activity_type: "diary",
      status: "due", window_start: hours(-1), window_end: hours(5) }]).select("id").single(), "open").data.id;
    const adaptiveOpen = must(await svc.from("participant_activities").insert([{ participant_id: pid, study_id: studyId, instrument_version_id: adaptiveVersionId,
      activity_type: "questionnaire", status: "due", window_start: hours(-1), window_end: hours(5) }]).select("id").single(), "adaptive open").data.id;
    must(await svc.from("participant_notifications").insert([{ participant_id: pid, org_id: orgId, study_id: studyId, activity_id: done, kind: "ready",
      status: "sent", scheduled_for: hours(-30), sent_at: hours(-30), channel: "email", trigger_type: "reminder" }]), "reminder");

    const ctx = await browser.newContext({ viewport: { width: 400, height: 860 }, deviceScaleFactor: 2, locale: lang === "es" ? "es-US" : "en-US", timezoneId: "America/Chicago" });
    await ctx.addInitScript(() => {
      window.__spoken = [];
      const synth = { speak: (u) => { window.__spoken.push({ text: u.text, lang: u.lang }); setTimeout(() => u.onend && u.onend(), 50); }, cancel: () => {} };
      Object.defineProperty(window, "speechSynthesis", { value: synth, configurable: true });
      Object.defineProperty(window, "SpeechSynthesisUtterance", { value: function (text) { this.text = text; this.lang = ""; }, configurable: true, writable: true });
    });
    const page = await ctx.newPage();
    // Sign-in page.
    await page.goto(`${BASE}/participant360/login`, { waitUntil: "networkidle", timeout: 180000 });
    if (lang === "es") await page.getByRole("button", { name: T.spanish }).click();
    await snap(page, lang, "sign-in", "Sign-in page");
    await page.getByRole("button", { name: lang === "es" ? "English" : T.spanish }).isVisible().catch(() => false);
    await page.locator('input[type="email"]').fill(email);
    await page.locator('input[type="password"]').fill(password);
    await page.locator('button[type="submit"]').first().click();
    await page.waitForURL(`${BASE}/participant360`, { timeout: 60000 });
    // Part 57: the first sign-in guide (4 screens), shown once.
    await page.getByTestId("p360-guide").waitFor({ timeout: 60000 });
    for (let g = 1; g <= 4; g++) {
      await snap(page, lang, `guide-${g}`, `First sign-in guide, screen ${g} of 4`);
      await page.getByRole("button", { name: g < 4 ? T.next : T.start, exact: true }).click();
    }
    await page.getByTestId("p360-guide").waitFor({ state: "detached", timeout: 30000 });
    await page.getByRole("button", { name: T.activities, exact: true }).first().waitFor({ timeout: 60000 });
    await page.waitForLoadState("networkidle");
    await snap(page, lang, "home", "Portal home: today's entry, progress, upcoming");
    for (const [tab, name, what] of [[T.activities, "activities", "Activities: open, missed and completed entries"], [T.messages, "messages", "Messages: reminder emails sent"], [T.settings, "settings", "Settings: language, text size, email reminders"]]) {
      const b = page.getByRole("button", { name: tab, exact: true });
      if (await b.count()) { await b.first().click(); await snap(page, lang, name, what); } else { console.log(`FAIL no ${tab} tab`); failures++; }
    }
    // Website layout on a laptop or desktop (the portal follows the screen width).
    await page.setViewportSize({ width: 1366, height: 900 });
    for (const [tab, name, what] of [[lang === "es" ? "Panel" : "Dashboard", "desktop-home", "Website layout (laptop or desktop): home"], [T.activities, "desktop-activities", "Website layout: activities"], [T.settings, "desktop-settings", "Website layout: settings"]]) {
      await page.getByRole("navigation").getByRole("button", { name: tab, exact: true }).click();
      await snap(page, lang, name, what);
    }
    await page.setViewportSize({ width: 400, height: 860 });
    await page.getByRole("button", { name: T.settings, exact: true }).first().click();
    if (A11Y) {
      // Largest text size from Settings: home and Settings must still fit 320 px and pass axe (WCAG 1.4.4, 1.4.10).
      const xl = page.getByRole("button", { name: lang === "es" ? "Muy grande" : "Extra large", exact: true });
      await xl.click();
      if ((await xl.getAttribute("aria-pressed")) !== "true") { console.log(`A11Y ${lang}: text size button did not take effect`); failures++; }
      const zoom = await page.evaluate(() => getComputedStyle(document.querySelector("[style*='zoom']") ?? document.body).zoom);
      if (String(zoom) !== "1.4") { console.log(`A11Y ${lang}: page zoom is ${zoom}, expected 1.4`); failures++; }
      await page.screenshot({ path: `${OUT}/${lang}/a11y-settings-extra-large.png`, fullPage: true });
      await audit(page, lang, "settings-extra-large");
      await page.getByRole("button", { name: T.activities, exact: true }).first().click();
      await audit(page, lang, "activities-extra-large");
      await page.getByRole("button", { name: T.settings, exact: true }).first().click();
      await page.getByRole("button", { name: lang === "es" ? "Mediano" : "Medium", exact: true }).click();
    }
    // The diary, one screen at a time, to the safety message.
    await page.goto(`${BASE}/participant360/diary?activity=${open}`, { waitUntil: "networkidle", timeout: 120000 });
    await page.getByRole("progressbar").waitFor({ timeout: 60000 });
    if (A11Y) {
      const heading = (await page.locator("h2").first().innerText()).trim();
      await page.getByRole("button", { name: T.readAloud }).click();
      const spoken = await page.evaluate(() => window.__spoken);
      const ok = spoken.length === 1 && spoken[0].text.startsWith(heading) && spoken[0].lang === (lang === "es" ? "es-US" : "en-US");
      if (!ok) { console.log(`A11Y ${lang}: read aloud said ${JSON.stringify(spoken)}, expected to start with "${heading}"`); failures++; }
      else console.log(`A11Y ${lang}/diary: read aloud OK`);
      await page.getByRole("button", { name: lang === "es" ? "Dejar de leer" : "Stop reading" }).click().catch(() => {});
    }
    for (let i = 1; i <= 8; i++) {
      if (await page.getByRole("button", { name: T.send }).count()) break;
      await snap(page, lang, `diary-question-${i}`, `Diary question ${i} (blank, as the participant first sees it)`);
      await answer(page, lang);
      await page.getByRole("button", { name: T.next, exact: true }).click();
    }
    await snap(page, lang, "diary-review", "Review screen before sending, with 'What happens next'");
    await page.getByRole("button", { name: T.send }).click();
    await page.getByText(lang === "es" ? /Este portal no se vigila/ : /This portal is not watched/).waitFor({ timeout: 60000 });
    await snap(page, lang, "diary-sent-safety-message", "After sending, when an answer met a safety rule: emergency message");
    await page.goto(`${BASE}/participant360/diary?activity=${adaptiveOpen}`, { waitUntil: "networkidle", timeout: 120000 });
    await page.getByRole("progressbar").waitFor({ timeout: 60000 });
    for (let i = 1; i <= 12; i++) {
      if (await page.getByRole("button", { name: T.send }).count()) break;
      await snap(page, lang, `adaptive-question-${i}`, `Adaptive questionnaire (synthetic sample), question ${i}: chosen from the earlier answers`);
      await page.getByRole("radio").nth(2).click();
      await page.getByRole("button", { name: T.next, exact: true }).click();
    }
    await snap(page, lang, "adaptive-review", "Adaptive questionnaire: review screen (explains that not every question is shown)");
    await page.getByRole("button", { name: T.send }).click();
    await page.getByText(lang === "es" ? /Gracias\. Sus respuestas se enviaron/ : /Thank you\. Your answers were sent/).waitFor({ timeout: 60000 });
    const scored = await svc.from("p360_cat_scores").select("t_score").eq("participant_id", pid);
    if ((scored.data ?? []).length !== 1) { console.log(`FAIL ${lang}: adaptive answers not scored by the server`); failures++; }
    else console.log(`${lang}: adaptive answers saved and scored (T ${scored.data[0].t_score})`);
    // My answers and "Report a mistake".
    await page.goto(`${BASE}/participant360/entries`, { waitUntil: "networkidle", timeout: 120000 });
    await page.getByRole("button", { name: T.report }).first().waitFor({ timeout: 60000 });
    await page.getByTestId("my-trend").waitFor({ timeout: 30000 });
    await snap(page, lang, "my-answers", "My answers and corrections, with the trend chart (shown only when the questionnaire allows it)");
    await page.getByRole("button", { name: T.report }).first().click();
    await page.getByRole("dialog").waitFor({ timeout: 30000 });
    await snap(page, lang, "report-a-mistake", "Report a mistake form");
    if (A11Y) {
      const inside = await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'));
      await page.keyboard.press("Escape");
      const closed = await page.getByRole("dialog").count() === 0;
      const back = await page.evaluate(() => document.activeElement?.tagName === "BUTTON");
      if (!inside || !closed || !back) { console.log(`A11Y ${lang}/report-a-mistake: dialog keyboard (focus inside ${inside}, Escape closes ${closed}, focus returned ${back})`); failures++; }
      else console.log(`A11Y ${lang}/report-a-mistake: dialog keyboard OK`);
    }
    await ctx.close();
  }

  const lines = ["# Participant360 IRB/ethics pack", "", `Generated ${new Date().toISOString().slice(0, 10)} by \`node tests/e2e/p360-irb-pack.mjs\` (synthetic data, DEV).`,
    "Every screen and message a participant sees, in English and Spanish. Phone-sized screen (400 px wide).", ""];
  for (const lang of LANGS) {
    lines.push(`## ${lang === "en" ? "English" : "Spanish"}`, "", "| File | What it shows |", "|---|---|");
    for (const r of index[lang]) lines.push(`| ${lang}/${r.file} | ${r.what} |`);
    lines.push("");
  }
  writeFileSync(`${OUT}/index.md`, lines.join("\n"));
  console.log(`index: ${OUT}/index.md (${index.en.length} + ${index.es.length} items)`);
} catch (e) {
  console.error("IRB pack aborted:", e);
  failures++;
} finally {
  if (browser) await browser.close();
  for (const pid of participantIds) {
    for (const t of ["p360_cat_scores", "p360_alerts", "participant_notifications", "p360_audit_trail", "p360_accounts", "participant_responses", "participant_activities"]) await svc.from(t).delete().eq("participant_id", pid);
    await svc.from("participants").delete().eq("id", pid);
  }
  if (studyId) { await svc.from("p360_alert_rules").delete().eq("study_id", studyId); await svc.from("p360_alert_outbox").delete().eq("study_id", studyId); }
  if (versionId) { await svc.from("instrument_items").delete().eq("instrument_version_id", versionId); await svc.from("instrument_versions").delete().eq("id", versionId); }
  if (instrumentId) await svc.from("instruments").delete().eq("id", instrumentId);
  if (adaptiveVersionId) { await svc.from("instrument_items").delete().eq("instrument_version_id", adaptiveVersionId); await svc.from("instrument_versions").delete().eq("id", adaptiveVersionId); }
  if (adaptiveInstrumentId) await svc.from("instruments").delete().eq("id", adaptiveInstrumentId);
  if (siteId) await svc.from("sites").delete().eq("id", siteId);
  if (studyId) await svc.from("studies").delete().eq("id", studyId);
  if (orgId) { await svc.from("p360_audit_trail").delete().eq("org_id", orgId); await svc.from("user_roles").delete().eq("org_id", orgId); }
  for (const id of userIds) await svc.auth.admin.deleteUser(id);
  if (orgId) await svc.from("organizations").delete().eq("id", orgId);
  if (server) { if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(server.pid), "/T", "/F"], { shell: true }); else server.kill(); }
  console.log(failures ? `\n${failures} FAILED` : "\nALL DONE");
  process.exit(failures ? 1 : 0);
}
