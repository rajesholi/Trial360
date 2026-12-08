// Part 61 (docs/part61-plan.md): Site360 study-first navigation in a real browser (DEV Supabase only).
// Studies page, New study (managers only, duplicate code refused), study workspace in the URL, data per study,
// unknown study refused, ISF and Participant360 pages follow the study, one-study users skip Studies,
// Site Activation "Not applicable" instead of delete (Fix 20).
// Usage: node tests/e2e/site360-workspace.mjs   (starts its own `next dev` on port 3100 with .env.dev)
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";
process.loadEnvFile(".env.dev");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!url.includes("ikjusswwskrkjwxovgza")) throw new Error("not dev");
const svc = createClient(url, process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const PORT = 3100;
const BASE = `http://localhost:${PORT}`;
const run = randomUUID().slice(0, 8);
mkdirSync("test-screenshots", { recursive: true });
const shot = (p, n) => p.screenshot({ path: `test-screenshots/e2e-p61-${n}.png`, fullPage: true });
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
const pw = () => `Pw-${randomUUID()}`;
const coord = { email: `e2e-p61-c-${run}@example.test`, password: pw() };
const inv = { email: `e2e-p61-i-${run}@example.test`, password: pw() };
const solo = { email: `e2e-p61-s-${run}@example.test`, password: pw() };
const orgIds = [], siteIds = [], studyIds = [], userIds = [];
let server, browser;

function startServer() {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, SUPABASE_SERVICE_ROLE_KEY: process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, PORT: String(PORT), RESEND_API_KEY: "" };
    server = spawn("npx", ["next", "dev", "-p", String(PORT)], { env, shell: true });
    const timer = setTimeout(() => reject(new Error("server start timeout")), 180000);
    server.stdout.on("data", (d) => { if (/Ready|ready in|Local:/i.test(String(d))) { clearTimeout(timer); resolve(); } });
    server.stderr.on("data", (d) => process.stderr.write(String(d).slice(0, 300)));
  });
}

async function makeOrg(tag) {
  const orgId = must(await svc.from("organizations").insert([{ name: `e2e-p61-${tag}-${run}`, type: "Site" }]).select("id").single(), "org").data.id;
  orgIds.push(orgId);
  const siteId = must(await svc.from("sites").insert([{ org_id: orgId, site_name: `P61 Site ${tag} ${run}`, site_code: `S${tag}`, pi_name: "Dr Pat Lee", status: "Active" }]).select("id").single(), "site").data.id;
  siteIds.push(siteId);
  return { orgId, siteId };
}
async function makeUser(u, orgId, role, name) {
  u.id = must(await svc.auth.admin.createUser({ email: u.email, password: u.password, email_confirm: true }), "user").data.user.id;
  userIds.push(u.id);
  must(await svc.from("user_roles").insert([{ user_id: u.id, org_id: orgId, role, email: u.email, full_name: name, is_active: true }]), "role");
}
async function makeStudy(orgId, siteId, userId, code, protocol) {
  const id = must(await svc.from("studies").insert([{ org_id: orgId, user_id: userId, study_id: code, status: "Active", protocol, phase: "Phase II", sponsor: "E2E" }]).select("id").single(), "study").data.id;
  studyIds.push(id);
  must(await svc.from("site_studies").insert([{ site_id: siteId, study_id: id, org_id: orgId, status: "Active" }]), "site study");
  return id;
}
async function signIn(page, u) {
  await page.goto(`${BASE}/site360/login`, { waitUntil: "networkidle", timeout: 180000 });
  await page.fill('input[type="email"]', u.email);
  await page.fill('input[type="password"]', u.password);
  await page.getByRole("button", { name: /sign in/i }).first().click();
}
async function apiAs(u, body) {
  const anon = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  const { data } = await anon.auth.signInWithPassword({ email: u.email, password: u.password });
  const r = await fetch(`${BASE}/api/v1/site360/studies`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session.access_token}` }, body: JSON.stringify(body) });
  return r.status;
}

try {
  // Org 1: two studies, a coordinator and an investigator. Org 2: one study, one coordinator.
  const o1 = await makeOrg("A");
  await makeUser(coord, o1.orgId, "Site Coordinator", "Casey Coord");
  await makeUser(inv, o1.orgId, "Investigator", "Ivy Invest");
  const codeA = `P61A-${run}`, codeB = `P61B-${run}`, codeC = `P61C-${run}`;
  const studyA = await makeStudy(o1.orgId, o1.siteId, coord.id, codeA, "Alpha protocol");
  const studyB = await makeStudy(o1.orgId, o1.siteId, coord.id, codeB, "Beta protocol");
  for (const [sid, name] of [[studyA, "Anna Alpha"], [studyB, "Ben Beta"]]) {
    must(await svc.from("participants").insert([{ org_id: o1.orgId, study_id: sid, site_id: o1.siteId, participant_code: `${name.slice(0, 2).toUpperCase()}-${run}`,
      full_name: name, email: `e2e-p61-${name.split(" ")[0].toLowerCase()}-${run}@example.test`, status: "screening" }]), "participant");
  }
  const o2 = await makeOrg("B");
  await makeUser(solo, o2.orgId, "Site Coordinator", "Solo Coord");
  const soloStudy = await makeStudy(o2.orgId, o2.siteId, solo.id, `P61S-${run}`, "Solo protocol");

  await startServer();
  browser = await chromium.launch({ channel: "chrome" });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });

  // 1. A coordinator with two studies lands on Studies.
  await signIn(page, coord);
  await page.getByRole("heading", { name: "Studies" }).waitFor({ timeout: 90000 });
  check(new URL(page.url()).pathname === "/site360", "two-study user lands on /site360 (Studies)");
  check(await page.getByRole("button", { name: `Open study ${codeA}` }).isVisible() && await page.getByRole("button", { name: `Open study ${codeB}` }).isVisible(), "both study cards shown");
  check(await page.getByRole("button", { name: "Dashboard" }).count() === 0, "site level has no study links (no Dashboard)");
  check(await page.getByRole("button", { name: "User management" }).isVisible(), "site level has User management");
  check(await page.getByRole("button", { name: "New study" }).isVisible(), "coordinator sees New study");
  await shot(page, "1-studies");

  // 2. New study: duplicate code refused with a message; a new code is added.
  await page.getByRole("button", { name: "New study" }).click();
  const dlg = page.getByRole("dialog", { name: "New study" });
  check(await dlg.getByRole("button", { name: "Add study" }).isDisabled(), "Add study disabled until a Study ID is entered");
  check(await dlg.getByText(/What happens next:/).isVisible(), "New study explains what happens next");
  await dlg.getByPlaceholder("e.g. T360-101").fill(codeA);
  await dlg.getByRole("button", { name: "Add study" }).click();
  await dlg.getByRole("alert").waitFor({ timeout: 30000 });
  check(/already exists/.test(await dlg.getByRole("alert").innerText()), "duplicate study ID refused with a message");
  await dlg.getByPlaceholder("e.g. T360-101").fill(codeC);
  await dlg.getByPlaceholder("e.g. A Phase I Study of...").fill("Gamma protocol");
  await dlg.getByRole("button", { name: "Add study" }).click();
  await page.getByRole("button", { name: `Open study ${codeC}` }).waitFor({ timeout: 30000 });
  check(await page.getByText(`Study ${codeC} added`).isVisible(), "new study confirmation shown");
  const { data: newStudy } = await svc.from("studies").select("id, user_id, org_id").eq("study_id", codeC).maybeSingle();
  if (newStudy) studyIds.push(newStudy.id);
  const { data: newLink } = await svc.from("site_studies").select("created_by, activation_date").eq("study_id", newStudy?.id ?? "").maybeSingle();
  check(newStudy?.user_id === coord.id && newStudy?.org_id === o1.orgId, "new study saved with creator and organisation");
  check(newLink?.created_by === coord.id && !!newLink?.activation_date, "new study linked to the site with creator and date");
  await shot(page, "2-new-study");

  // 3. Open study A: URL, header, study sidebar, participants of A only.
  await page.getByRole("button", { name: `Open study ${codeA}` }).click();
  await page.waitForURL(`**/site360/studies/${studyA}/dashboard`, { timeout: 30000 });
  check(true, "opening a study puts it in the URL");
  check((await page.getByLabel("Current study").innerText()).trim() === codeA, "header names the current study");
  check(await page.getByRole("button", { name: "User management" }).count() === 0, "study level has no User management");
  check(await page.getByRole("button", { name: "New study" }).count() === 0, "study workspace has no New study button");
  await page.getByRole("button", { name: "Participants" }).first().click();
  await page.waitForURL(`**/site360/studies/${studyA}/participants`);
  await page.getByText(`AN-${run}`).first().waitFor({ timeout: 30000 });
  check(await page.getByText(`BE-${run}`).count() === 0, "study A shows only its own participants");
  await page.reload({ waitUntil: "networkidle" });
  await page.getByText(`AN-${run}`).first().waitFor({ timeout: 60000 });
  check(new URL(page.url()).pathname === `/site360/studies/${studyA}/participants`, "refresh keeps the study and page");
  await shot(page, "3-study-a-participants");

  // 4. Back to all studies, Continue, then study B.
  await page.getByRole("button", { name: "All studies" }).click();
  await page.waitForURL(/\/site360$/);
  check(await page.getByRole("button", { name: `Continue ${codeA}` }).isVisible(), "Continue <last study> shown");
  await page.getByRole("button", { name: `Open study ${codeB}` }).click();
  await page.waitForURL(`**/site360/studies/${studyB}/dashboard`);
  await page.getByRole("button", { name: "Participants" }).first().click();
  await page.getByText(`BE-${run}`).first().waitFor({ timeout: 30000 });
  check(await page.getByText(`AN-${run}`).count() === 0, "study B shows only its own participants");
  await page.goBack();
  await page.waitForURL(`**/site360/studies/${studyB}/dashboard`);
  check(await page.getByRole("heading", { name: "Study dashboard" }).isVisible(), "browser Back returns to the previous page");

  // 5. A study that is not this site's is refused.
  await page.goto(`${BASE}/site360/studies/${soloStudy}/dashboard`, { waitUntil: "networkidle" });
  await page.getByText("That study does not exist or you do not have access to it.").waitFor({ timeout: 60000 });
  check(true, "another organisation's study URL returns to Studies with a message");
  await shot(page, "5-no-access");

  // 6. ISF and Participant360 pages follow the study.
  await page.getByRole("button", { name: `Open study ${codeB}` }).click();
  await page.waitForURL(`**/site360/studies/${studyB}/dashboard`);
  await page.locator("aside").getByRole("button", { name: "ISF" }).click();
  await page.waitForURL(`**/site360/isf?study=${studyB}`, { timeout: 60000 });
  await page.getByLabel("Study").waitFor({ timeout: 90000 });
  check((await page.getByLabel("Study").innerText()).startsWith(codeB), "ISF opens on the workspace study");
  check(await page.locator('select[aria-label="Study"]').count() === 0, "ISF has no study dropdown");
  await shot(page, "6-isf");
  // ISF top bar in the Site360 look, on one line at 1440px and 1366px (owner 2026-12-05).
  for (const w of [1440, 1366]) {
    await page.setViewportSize({ width: w, height: 900 });
    await page.waitForTimeout(400);
    const hdr = await page.locator("header").evaluate((h) => ({ fits: h.scrollWidth <= h.clientWidth, tall: Math.round(h.getBoundingClientRect().height) }));
    check(hdr.fits && hdr.tall === 56, `ISF top bar fits on one line at ${w}px ${JSON.stringify(hdr)}`);
    if (w === 1366) await shot(page, "6b-isf-1366");
  }
  await page.setViewportSize({ width: 1400, height: 950 });
  await page.getByRole("link", { name: `Back to ${codeB}` }).click();
  await page.waitForURL(`**/site360/studies/${studyB}/dashboard`, { timeout: 60000 });
  check(true, "ISF Back returns to the study workspace");
  await page.goto(`${BASE}/site360/participant360/follow-up?study=${studyA}`, { waitUntil: "networkidle" });
  await page.getByLabel("Study").waitFor({ timeout: 90000 });
  check((await page.getByLabel("Study").innerText()).startsWith(codeA), "Diary follow-up opens on the study in the URL");
  check(await page.locator('select[aria-label="Study"]').count() === 0, "Diary follow-up has no study dropdown");
  check((await page.getByRole("link", { name: "Back to study" }).getAttribute("href")) === `/site360/studies/${studyA}/dashboard`, "Diary follow-up Back leads to the study");
  await page.goto(`${BASE}/site360/participant360/alerts?study=${soloStudy}`, { waitUntil: "networkidle" });
  await page.getByText("That study does not exist or you do not have access to it.").waitFor({ timeout: 60000 });
  check(true, "Safety alerts refuses another organisation's study");

  // 7. Site Activation: the checklist is no longer added on page load (Part 70); its full flow is in site360-activation.mjs.
  await page.goto(`${BASE}/site360/studies/${studyA}/activation`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Add the standard checklist" }).waitFor({ timeout: 90000 });
  check((await svc.from("site_activation_items").select("id").eq("study_id", studyA)).data?.length === 0, "opening Site Activation adds nothing by itself");
  check(await page.locator('button[title="Delete item"]').count() === 0, "no Delete button on activation items");
  await shot(page, "7-activation");

  // 7b. Study team (Fix 21): add a site user with a study role, then end the membership with a reason.
  await page.goto(`${BASE}/site360/studies/${studyA}/team`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Study team" }).waitFor({ timeout: 90000 });
  await page.getByRole("button", { name: "Add to team" }).click();
  const teamDlg = page.getByRole("dialog", { name: "Add to the study team" });
  check(await teamDlg.getByRole("button", { name: "Add to team" }).isDisabled(), "Add to team disabled until a person is chosen");
  await teamDlg.getByLabel("Person").selectOption(inv.id);
  await teamDlg.getByLabel("Study role").selectOption("Sub-Investigator");
  await teamDlg.getByRole("button", { name: "Add to team" }).click();
  await page.getByText("Ivy Invest was added").waitFor({ timeout: 30000 });
  check(await page.locator("tr", { hasText: "Ivy Invest" }).getByText("Sub-Investigator").isVisible(), "team member listed with the study role");
  await shot(page, "7b-team");
  await page.getByRole("button", { name: "Remove Ivy Invest from the team" }).click();
  const endDlg = page.getByRole("dialog", { name: "Remove Ivy Invest" });
  check(await endDlg.getByRole("button", { name: "Remove from team" }).isDisabled(), "Remove needs a reason");
  await endDlg.getByLabel("Reason").fill("Moved to another study");
  await endDlg.getByRole("button", { name: "Remove from team" }).click();
  await page.getByText("is no longer on the").waitFor({ timeout: 30000 });
  await page.getByRole("button", { name: /Show ended memberships \(1\)/ }).click();
  check(await page.getByText(/Moved to another study/).isVisible(), "ended membership kept with its reason");
  const { data: mem } = await svc.from("study_members").select("is_active, deactivated_at").eq("study_id", studyA).eq("user_id", inv.id).single();
  check(mem?.is_active === false && !!mem?.deactivated_at, "membership row kept, ended with a server time");
  for (const [pnl, name] of [["dashboard", "dash"], ["participants", "parts"], ["safety", "safety"], ["tasks", "tasks"]]) {
    await page.goto(`${BASE}/site360/studies/${studyA}/${pnl}`, { waitUntil: "networkidle" });
    await page.waitForTimeout(1500);
    await shot(page, `look-${name}`);
  }
  await page.goto(`${BASE}/site360?view=users`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1500);
  await shot(page, "look-users");

  // 8. An investigator sees studies but cannot add one (page and API).
  await ctx.clearCookies();
  await page.evaluate(() => localStorage.clear());
  await signIn(page, inv);
  await page.getByRole("heading", { name: "Studies" }).waitFor({ timeout: 90000 });
  check(await page.getByRole("button", { name: "New study" }).count() === 0, "investigator does not see New study");
  check(await apiAs(inv, { study_id: `P61X-${run}`, phase: "Phase I", status: "Startup" }) === 403, "API refuses New study from an investigator (403)");
  check(await apiAs(coord, { study_id: codeB, phase: "Phase I", status: "Startup" }) === 409, "API refuses a duplicate study ID (409)");

  // 9. A one-study user goes straight into the study.
  await ctx.clearCookies();
  await page.evaluate(() => localStorage.clear());
  await signIn(page, solo);
  await page.waitForURL(`**/site360/studies/${soloStudy}/dashboard`, { timeout: 90000 });
  check(true, "one-study user skips Studies and opens the study");
  await shot(page, "9-solo");

  // 10. Fix 24: TMF360 and Site360 share one login per browser. A TMF360 sign-in in another tab pauses an open
  // Site360 page; a TMF360 login opening Site360 or the ISF is told so and is not signed out.
  const tmfOrg = must(await svc.from("organizations").insert([{ name: `e2e-p61-tmf-${run}`, type: "Sponsor" }]).select("id").single(), "tmf org").data.id;
  orgIds.push(tmfOrg);
  const tmf = { email: `e2e-p61-t-${run}@example.test`, password: pw() };
  await makeUser(tmf, tmfOrg, "System Administrator", "Tess Tmf");
  const anon = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  const { data: tmfAuth } = must(await anon.auth.signInWithPassword({ email: tmf.email, password: tmf.password }), "tmf sign in");
  const storageKey = `sb-${new URL(url).hostname.split(".")[0]}-auth-token`;
  const tmfSession = JSON.stringify(tmfAuth.session);

  // 10a. Another tab signs in to TMF360 while the solo user's workspace is open.
  const tab2 = await ctx.newPage();
  await tab2.goto(`${BASE}/site360/login`, { waitUntil: "networkidle" });
  await tab2.evaluate(([k, v]) => localStorage.setItem(k, v), [storageKey, tmfSession]);
  await page.getByText("Another tab signed in as a different account").waitFor({ timeout: 30000 });
  check(await page.getByRole("alertdialog").getByText(tmf.email, { exact: true }).isVisible() && await page.getByRole("alertdialog").getByText(solo.email, { exact: true }).isVisible(), "open workspace pauses and names both accounts");
  check(await page.getByRole("button", { name: `Continue as ${tmf.email}` }).isVisible(), "offers to continue as the new account");
  await shot(page, "10a-switched");
  // 10b. Another tab signs out.
  await tab2.evaluate((k) => localStorage.removeItem(k), storageKey);
  await page.getByText("You were signed out in another tab").waitFor({ timeout: 30000 });
  check(true, "open workspace pauses when another tab signs out");
  await tab2.close();

  // 10c. A TMF360 login opening Site360: message, and the TMF360 sign-in is kept.
  await page.evaluate(([k, v]) => { localStorage.clear(); localStorage.setItem(k, v); }, [storageKey, tmfSession]);
  await page.goto(`${BASE}/site360`, { waitUntil: "networkidle" });
  await page.getByText("This account isn't set up for Site360").waitFor({ timeout: 90000 });
  check(page.url().endsWith("/site360"), "TMF360 login opening Site360 stays with a message");
  check(await page.evaluate((k) => !!localStorage.getItem(k), storageKey), "Site360 no longer signs the TMF360 login out");
  // 10d. Same on the ISF, then Sign out.
  await page.goto(`${BASE}/site360/isf?study=${studyB}`, { waitUntil: "networkidle" });
  await page.getByText("This account isn't set up for Site360").waitFor({ timeout: 90000 });
  check(page.url().includes("/site360/isf"), "TMF360 login stays on the ISF page with a message");
  check(await page.getByText(tmf.email).isVisible(), "message names the signed-in account");
  await shot(page, "10-isf-wrong-account");
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL("**/site360/login", { timeout: 60000 });
  check(true, "Sign out leads to the Site360 login");

  check(errors.length === 0, `no page errors or dialogs${errors.length ? `: ${errors.join(" | ")}` : ""}`);
} catch (e) {
  console.error(e);
  failures.push(String(e?.message || e));
} finally {
  if (browser) await browser.close();
  for (const id of studyIds) {
    await svc.from("study_members").delete().eq("study_id", id);
    await svc.from("participants").delete().eq("study_id", id);
    await svc.from("site_activation_items").delete().eq("study_id", id);
  }
  for (const id of siteIds) { await svc.from("site_studies").delete().eq("site_id", id); }
  for (const id of siteIds) { await svc.from("isf_audit_trail").delete().eq("site_id", id); await svc.from("sites").delete().eq("id", id); }
  for (const id of studyIds) await svc.from("studies").delete().eq("id", id);
  for (const id of orgIds) { await svc.from("p360_audit_trail").delete().eq("org_id", id); await svc.from("user_roles").delete().eq("org_id", id); }
  for (const id of userIds) await svc.auth.admin.deleteUser(id);
  for (const id of orgIds) await svc.from("organizations").delete().eq("id", id);
  if (server) { if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(server.pid), "/T", "/F"], { shell: true }); else server.kill(); }
  console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL PASSED");
  process.exit(failures.length ? 1 : 0);
}
