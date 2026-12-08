// Part 34a e2e: study-first navigation (docs/part34-plan.md D153–D157). Real browser, local app, DEV Supabase only.
// Usage: node tests/e2e/part34.mjs   (starts `next dev` itself; needs .env.dev)
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";

const root = path.resolve(import.meta.dirname, "../..");
process.loadEnvFile(path.join(root, ".env.dev"));
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!URL_?.includes("ikjusswwskrkjwxovgza")) throw new Error("Refusing: not the dev project");
const admin = createClient(URL_, process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const PORT = 3134;
const BASE = `http://localhost:${PORT}`;
const OUT = path.join(root, "test-screenshots", "e2e");
fs.mkdirSync(OUT, { recursive: true });
const run = Math.random().toString(16).slice(2, 8);
const results = [];
const check = (name, ok, note = "") => { results.push({ name, ok, note }); console.log(ok ? "PASS" : "FAIL", name, note); };

// Org A: one admin, two studies. Org B: one admin, one study (D154), and a study org A must not open (D155).
const orgs = [];
async function makeOrg(tag, studyCodes) {
  const { data: org } = await admin.from("organizations").insert([{ name: `test-${run}-p34${tag}` }]).select("id").single();
  const email = `e2e-p34${tag}-${run}@example.test`;
  const password = `E2e-${run}-Pass!`;
  const { data: u, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  await admin.from("organizations").update({ created_by: u.user.id }).eq("id", org.id);
  const { error: rErr } = await admin.from("user_roles").insert([{ user_id: u.user.id, org_id: org.id, email, role: "System Administrator", is_active: true, full_name: `E2E ${tag}` }]);
  if (rErr) throw rErr;
  const studies = [];
  for (const code of studyCodes) {
    const { data: st, error: sErr } = await admin.from("studies").insert([{ org_id: org.id, user_id: u.user.id, study_id: `${code}-${run}`, protocol: "E2E protocol", phase: "Phase II", status: "Active", sponsor: "E2E" }]).select("id, study_id").single();
    if (sErr) throw sErr;
    studies.push(st);
  }
  const o = { id: org.id, userId: u.user.id, email, password, studies };
  orgs.push(o);
  return o;
}
async function cleanup() {
  for (const o of orgs) {
    await admin.from("tmf_config").delete().eq("org_id", o.id);
    await admin.from("studies").delete().eq("org_id", o.id);
    await admin.from("user_roles").delete().eq("user_id", o.userId);
    await admin.auth.admin.deleteUser(o.userId);
    await admin.from("organizations").delete().eq("id", o.id);
  }
}

let server;
function startServer() {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, SUPABASE_SERVICE_ROLE_KEY: process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, PORT: String(PORT) };
    server = spawn("npx", ["next", "dev", "-p", String(PORT)], { cwd: root, env, shell: true });
    const timer = setTimeout(() => reject(new Error("server start timeout")), 180000);
    server.stdout.on("data", (d) => { if (/Ready|ready in|Local:/i.test(String(d))) { clearTimeout(timer); resolve(); } });
    server.stderr.on("data", (d) => process.stderr.write(String(d).slice(0, 300)));
  });
}

async function signIn(page, o, url = `${BASE}/platform`) {
  // networkidle: filling before React hydrates gets the controlled inputs reset to empty.
  await page.goto(url, { waitUntil: "networkidle", timeout: 180000 });
  await page.waitForSelector('input[type="password"]', { timeout: 180000 });
  await page.fill('input[type="email"], input[placeholder*="organisation"]', o.email);
  await page.fill('input[type="password"]', o.password);
  await page.getByRole("button", { name: /log in/i }).click();
  await page.waitForTimeout(6000);
}
const sidebar = (page) => page.locator("aside").first().innerText();
const path_ = (page) => { const u = new URL(page.url()); return u.pathname + u.search; };

try {
  const A = await makeOrg("a", ["P34A1", "P34A2"]);
  const B = await makeOrg("b", ["P34B1"]);
  const [a1, a2] = A.studies;
  const [b1] = B.studies;
  await startServer();
  const browser = await chromium.launch({ channel: "chrome" });
  const errors = [];
  const newPage = async () => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const p = await ctx.newPage();
    p.on("pageerror", (e) => errors.push(e.message));
    return p;
  };

  // D154 not applicable (two studies): login lands on Studies at platform level.
  const page = await newPage();
  await signIn(page, A);
  await page.screenshot({ path: `${OUT}/p34-1-studies.png` });
  let side = await sidebar(page);
  check("two-study user lands on Studies (/platform)", path_(page) === "/platform" && /Choose a study/.test(await page.locator("main").innerText()), path_(page));
  check("platform sidebar: Administration, no study pages", /User management/.test(side) && /Releases & validation/.test(side) && !/Document Intake/.test(side) && !/Gap analysis/.test(side));

  // Open a study from its card.
  await page.getByRole("button", { name: `Open study ${a1.study_id}` }).click();
  await page.waitForTimeout(3000);
  side = await sidebar(page);
  check("study card opens the study dashboard URL", path_(page) === `/platform/studies/${a1.id}/dashboard`, path_(page));
  check("study sidebar: study pages, no Administration", /Document Intake/.test(side) && /Audit trail/.test(side) && /Study setup/.test(side) && !/User management/.test(side));
  check("header shows All studies and the current study (no study dropdown)", await page.getByRole("button", { name: "All studies" }).count() === 1 && (await page.getByLabel("Current study").innerText()) === a1.study_id && await page.locator("header select").count() === 0);
  await page.setViewportSize({ width: 1366, height: 800 });
  await page.waitForTimeout(500);
  const hdr = await page.locator("header").evaluate((h) => ({ fits: h.scrollWidth <= h.clientWidth, tall: h.getBoundingClientRect().height }));
  // The top bar is 56px tall since the public header look (owner 2026-12-05).
  check("header fits on one line at 1366px", hdr.fits && hdr.tall <= 56, JSON.stringify(hdr));
  await page.screenshot({ path: `${OUT}/p34-6-header-1366.png`, clip: { x: 0, y: 0, width: 1366, height: 60 } });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.screenshot({ path: `${OUT}/p34-2-study-dashboard.png` });

  // Panel in the URL; refresh keeps it (D153).
  await page.locator("aside").first().getByText("TMF Navigator", { exact: true }).click();
  await page.waitForTimeout(2000);
  check("navigating changes the URL", path_(page) === `/platform/studies/${a1.id}/navigator`, path_(page));
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForTimeout(6000);
  check("refresh keeps the study and the page", path_(page) === `/platform/studies/${a1.id}/navigator` && /Document Intake/.test(await sidebar(page)), path_(page));

  // Back button.
  await page.goBack();
  await page.waitForTimeout(2000);
  check("back button returns to the dashboard", path_(page) === `/platform/studies/${a1.id}/dashboard`, path_(page));

  // Another study is opened from the Studies page (the header has no study dropdown).
  await page.getByRole("button", { name: "All studies" }).click();
  await page.getByRole("button", { name: `Open study ${a2.study_id}` }).click();
  await page.waitForTimeout(3000);
  check("another study opens from the Studies page", path_(page) === `/platform/studies/${a2.id}/dashboard` && (await page.getByLabel("Current study").innerText()) === a2.study_id, path_(page));

  // All studies, Continue, platform panel URL.
  await page.getByRole("button", { name: "All studies" }).click();
  await page.waitForTimeout(2000);
  check("All studies returns to /platform with Continue", path_(page) === "/platform" && await page.getByRole("button", { name: new RegExp(`Continue ${a2.study_id}`) }).count() === 1, path_(page));
  await page.locator("aside").first().getByText("User management", { exact: true }).click();
  await page.waitForTimeout(2000);
  check("platform page URL uses ?view=", path_(page) === "/platform?view=users", path_(page));

  // 34b: one sidebar link per group of pages, shown as tabs; each tab keeps its own URL.
  await page.locator("aside").first().getByText("TMF Configuration", { exact: true }).click();
  await page.waitForTimeout(2000);
  check("platform: TMF Configuration has Configuration and AI assistance tabs", await page.getByRole("tab", { name: "AI assistance" }).count() === 1 && await page.getByRole("tab", { name: "Configuration" }).count() === 1);
  await page.goto(`${BASE}/platform/studies/${a1.id}/dashboard`, { waitUntil: "networkidle" });
  await page.waitForTimeout(6000);
  side = await sidebar(page);
  check("study sidebar is grouped (no Study Story, Recycle Bin, TMF Auditor links)", !/Study Story|Recycle Bin|TMF Auditor|Amendment tracker|Artifact browser/.test(side) && /Study setup/.test(side) && /Access/.test(side), side.replace(/\s+/g, " ").slice(0, 200));
  check("study dashboard has no New study button", await page.getByRole("button", { name: /New study/ }).count() === 0);
  await page.locator("aside").first().getByText("TMF Navigator", { exact: true }).click();
  await page.waitForTimeout(2000);
  await page.getByRole("tab", { name: "Study Story" }).click();
  await page.waitForTimeout(2000);
  check("Navigator tabs: Study Story keeps its own URL", path_(page) === `/platform/studies/${a1.id}/story` && await page.getByRole("tab", { name: "Study Story", selected: true }).count() === 1, path_(page));
  await page.locator("aside").first().getByText("Archive", { exact: true }).click();
  await page.waitForTimeout(2000);
  check("Archive groups Archive & retention, Archived and Recycle Bin", await page.getByRole("tab", { name: "Archive & retention" }).count() === 1 && await page.getByRole("tab", { name: "Recycle Bin" }).count() === 1 && await page.getByRole("tab", { name: "Archived" }).count() === 1);
  await page.locator("aside").first().getByRole("button", { name: "Study setup" }).click();
  await page.waitForTimeout(2000);
  check("Study setup opens Countries & sites with Lifecycle, Structure, TMF configuration tabs", path_(page) === `/platform/studies/${a1.id}/countries` && await page.getByRole("tab", { name: "Lifecycle" }).count() === 1 && await page.locator('a', { hasText: "Structure" }).count() >= 1 && await page.getByRole("tab", { name: "TMF configuration" }).count() === 1, path_(page));
  await page.getByRole("tab", { name: "TMF configuration" }).click();
  await page.waitForTimeout(5000);
  check("study TMF configuration shows this study's zones", /Trial Management/.test(await page.locator("main").innerText()));
  await page.locator("aside").first().getByRole("button", { name: "Access" }).click();
  await page.waitForTimeout(3000);
  const accessTxt = await page.locator("main").innerText();
  check("Access opens Study members for this study, with CRO & site access tab", path_(page) === `/platform/studies/${a1.id}/members` && new RegExp(`Study members · ${a1.study_id}`).test(accessTxt) && await page.getByRole("tab", { name: "CRO & site access" }).count() === 1, path_(page));
  check("study members page has no organisation user table", !/User Management/.test(accessTxt));
  await page.goto(`${BASE}/platform?view=users`, { waitUntil: "networkidle" });
  await page.waitForTimeout(6000);
  const usersTxt = await page.locator("main").innerText();
  check("platform User management has no study members section", /User Management/.test(usersTxt) && !/Study members ·/.test(usersTxt));
  await page.goto(`${BASE}/platform/studies/${a1.id}/report`, { waitUntil: "networkidle" });
  await page.waitForTimeout(6000);
  let dialogs = 0;
  page.on("dialog", (d) => { dialogs++; d.dismiss(); });
  await page.getByRole("button", { name: "Download Excel" }).click();
  await page.waitForTimeout(1000);
  check("Report: no approved documents shows an inline message, no popup", dialogs === 0 && /no approved documents to export yet/.test(await page.locator("main").innerText()));

  // 34c: personal pages in the header at both levels; organisation audit trail under Administration.
  await page.getByRole("button", { name: "All studies" }).click();
  await page.waitForTimeout(1500);
  side = await sidebar(page);
  check("sidebar no longer lists personal pages", !/Messages|Queries|My profile|My activity|Tracker|Ticket/.test(side));
  // Tasks, Messages, Queries and AI Specialist are study work: not in the header at platform level.
  const hdrTxt = await page.locator("header").innerText();
  check("platform header has no Tasks, Messages, Queries or AI Specialist", !/Tasks|Messages|Queries|AI Specialist/.test(hdrTxt) && /Help/.test(hdrTxt), hdrTxt.replace(/\s+/g, " "));
  await page.getByRole("button", { name: "Your account" }).click();
  await page.getByRole("menuitem", { name: "My activity" }).click();
  await page.waitForTimeout(1500);
  check("account menu opens My activity", path_(page) === "/platform?view=activity", path_(page));
  await page.getByRole("button", { name: "Your account" }).click();
  await page.getByRole("menuitem", { name: "Notifications" }).click();
  await page.waitForTimeout(1500);
  check("account menu opens Notifications (former Tracker)", path_(page) === "/platform?view=tracker" && /Notification Tracker/.test(await page.locator("main").innerText()), path_(page));
  await page.getByRole("button", { name: "Help" }).click();
  await page.getByRole("menuitem", { name: "Support ticket" }).click();
  await page.waitForTimeout(1500);
  check("help menu opens Support ticket", path_(page) === "/platform?view=ticket", path_(page));
  await page.locator("aside").first().locator("button").filter({ hasText: /^\s*Audit trail\s*$/ }).click();
  await page.waitForTimeout(4000);
  const orgAudit = await page.locator("main").innerText();
  check("Administration → Audit trail shows organisation-level changes", path_(page) === "/platform?view=orgaudit" && /Organisation audit trail/.test(orgAudit) && /User role added/.test(orgAudit), path_(page));
  await page.getByRole("button", { name: `Open study ${a1.study_id}` }).click().catch(async () => { await page.locator("aside").first().locator("button").filter({ hasText: /^\s*Studies\s*$/ }).click(); await page.getByRole("button", { name: `Open study ${a1.study_id}` }).click(); });
  await page.waitForTimeout(2500);
  const studyHdr = await page.locator("header").innerText();
  check("study header has Tasks, Messages, Queries and AI Specialist", ["Tasks", "Messages", "Queries", "AI Specialist"].every((t) => studyHdr.includes(t)), studyHdr.replace(/\s+/g, " "));
  await page.getByRole("button", { name: "Messages", exact: true }).click();
  await page.waitForTimeout(1500);
  check("header Messages inside a study stays in the study", path_(page) === `/platform/studies/${a1.id}/messages`, path_(page));
  await page.getByRole("button", { name: "Queries", exact: true }).click();
  await page.waitForTimeout(1500);
  check("header Queries inside a study stays in the study", path_(page) === `/platform/studies/${a1.id}/queries`, path_(page));
  await page.screenshot({ path: `${OUT}/p34-5-header.png` });
  check("study header fits on one line at 1440px", await page.locator("header").evaluate((h) => h.scrollWidth <= h.clientWidth));
  // The sidebar folds to an icon strip with labels on hover, and stays folded after a reload (owner 2026-12-05).
  await page.getByRole("button", { name: "Fold sidebar" }).click();
  await page.waitForTimeout(500);
  const foldedW = await page.locator('aside[aria-label="TMF360 navigation"]').evaluate((el) => el.getBoundingClientRect().width);
  check("sidebar folds to an icon strip", foldedW < 100, String(Math.round(foldedW)));
  await page.getByRole("button", { name: "Documents", exact: true }).hover();
  check("folded sidebar shows the page name on hover", await page.getByRole("tooltip").filter({ hasText: "Documents" }).isVisible());
  await page.screenshot({ path: `${OUT}/p34-7-folded.png` });
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Unfold sidebar" }).waitFor({ timeout: 60000 });
  check("folded sidebar is remembered after a reload", true);
  await page.getByRole("button", { name: "Unfold sidebar" }).click();
  await page.waitForTimeout(500);

  // D155: another organisation's study.
  await page.goto(`${BASE}/platform/studies/${b1.id}/dashboard`, { waitUntil: "networkidle" });
  await page.waitForTimeout(6000);
  check("study without access returns to Studies with a notice", path_(page) === "/platform" && /do not have access/.test(await page.locator("main").innerText()), path_(page));
  await page.screenshot({ path: `${OUT}/p34-3-no-access.png` });

  // D156: signed out, open a deep link, sign in, land on it.
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForTimeout(2000);
  await signIn(page, A, `${BASE}/platform/studies/${a1.id}/navigator`);
  check("sign-in returns to the link you came from", path_(page) === `/platform/studies/${a1.id}/navigator`, path_(page));

  // D154: one-study user goes straight in.
  const pageB = await newPage();
  await signIn(pageB, B);
  check("one-study user goes straight to the study dashboard", path_(pageB) === `/platform/studies/${b1.id}/dashboard`, path_(pageB));
  await pageB.screenshot({ path: `${OUT}/p34-4-one-study.png` });

  // The existing structure page still opens and leads back into the study.
  await page.goto(`${BASE}/platform/studies/${a1.id}/structure`, { waitUntil: "networkidle", timeout: 180000 });
  await page.waitForTimeout(4000);
  check("structure page links back to the study", await page.locator(`a[href="/platform/studies/${a1.id}/dashboard"]`).count() === 1);

  const realErrors = errors.filter((e) => !/favicon|Download the React DevTools|hydrat/i.test(e));
  check("no page errors", realErrors.length === 0, realErrors.slice(0, 3).join(" | "));
  await browser.close();
} catch (e) {
  check("run completed", false, e.message);
} finally {
  await cleanup().catch((e) => console.error("cleanup failed", e.message));
  if (server) {
    if (process.platform === "win32") spawnSync("taskkill", ["/PID", String(server.pid), "/T", "/F"]);
    else { try { process.kill(-server.pid); } catch { server.kill(); } }
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  process.exit(failed.length ? 1 : 0);
}
