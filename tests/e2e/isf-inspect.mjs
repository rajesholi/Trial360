// End-to-end ISF Phase 6c (docs/isf/phase6c-plan.md): the coordinator creates an inspection link; the visitor opens it
// with the access code (a wrong code first), browses the ISF Index and records, searches, opens a record and asks for a
// document; the coordinator sees the activity, answers with a record and adds it to the link; the visitor sees it; the
// coordinator ends the link and the visitor is turned away. Real browser, DEV Supabase only.
// Usage: start `next dev -p 3100` with .env.dev loaded, then: node tests/e2e/isf-inspect.mjs
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";
process.loadEnvFile(".env.dev");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!url.includes("ikjusswwskrkjwxovgza")) throw new Error("not dev");
const svc = createClient(url, process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const BASE = "http://localhost:3100";
const run = randomUUID().slice(0, 8);
const coord = { email: `e2e-isfi-c-${run}@example.test`, password: `Pw-${randomUUID()}` };
const pi = { email: `e2e-isfi-p-${run}@example.test`, password: `Pw-${randomUUID()}` };
mkdirSync("test-screenshots", { recursive: true });
const shot = (p, n) => p.screenshot({ path: `test-screenshots/e2e-isf-inspect-${n}.png`, fullPage: true });
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
let orgId, siteId, studyId, browser;
const userIds = [];

async function makeUser(u, role, name) {
  const id = must(await svc.auth.admin.createUser({ email: u.email, password: u.password, email_confirm: true }), "user").data.user.id;
  userIds.push(id); u.id = id;
  must(await svc.from("user_roles").insert([{ user_id: id, org_id: orgId, role, email: u.email, full_name: name, is_active: true }]), "role");
}
async function apiAs(u) {
  const client = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  const { data } = must(await client.auth.signInWithPassword({ email: u.email, password: u.password }), "sign in");
  const api = async (path, body) => {
    const res = await fetch(`${BASE}/api/v1/isf${path}`, { method: body ? "POST" : "GET", headers: { Authorization: `Bearer ${data.session.access_token}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const json = await res.json();
    if (!res.ok) throw new Error(`${path}: ${JSON.stringify(json)}`);
    return json;
  };
  return { client, api };
}

try {
  orgId = must(await svc.from("organizations").insert([{ name: `e2e-isfi-${run}`, type: "Site" }]).select("id").single(), "org").data.id;
  await makeUser(coord, "Site Coordinator", "Casey Coord");
  await makeUser(pi, "Investigator", "Dr Pat Lee");
  studyId = must(await svc.from("studies").insert([{ org_id: orgId, user_id: coord.id, study_id: `E2ISFI-${run}`, status: "Active", protocol: "Inspect", phase: "Phase II", sponsor: "E2E" }]).select("id").single(), "study").data.id;
  siteId = must(await svc.from("sites").insert([{ org_id: orgId, site_name: `E2E Inspect ${run}`, site_code: "303", pi_name: "Dr Pat Lee", status: "Active" }]).select("id").single(), "site").data.id;
  must(await svc.from("site_studies").insert([{ site_id: siteId, study_id: studyId, org_id: orgId, status: "Active" }]), "site study");
  must(await svc.from("study_members").insert([{ org_id: orgId, study_id: studyId, user_id: pi.id, email: pi.email, full_name: "Dr Pat Lee", role: "PI", is_active: true }]), "pi member");

  // Records through the real API: A approved (zone 05), B approved signed consent (restricted), C draft (zone 07).
  const c = await apiAs(coord);
  const p = await apiAs(pi);
  const indexId = (await c.api("/index", { site_id: siteId, study_id: studyId })).index_id;
  const { data: items } = await svc.from("isf_index_items").select("id, subartifact_code").eq("index_id", indexId);
  const itemId = (code) => items.find((i) => i.subartifact_code === code).id;
  const file = async (code, title) => {
    const staging = `${siteId}/staging/${coord.id}/${randomUUID()}/x.txt`;
    must(await c.client.storage.from("isf-documents").upload(staging, new Blob([`${title} ${run}`], { type: "text/plain" })), "upload");
    const receipt = await c.api("/uploads", { site_id: siteId, study_id: studyId, staging_path: staging, file_name: `${title}.txt` });
    return (await c.api("/records", { item_id: itemId(code), receipt_id: receipt.receipt_id, title })).record_id;
  };
  const approve = async (id) => { await c.api(`/records/${id}`, { action: "submit", comment: "" }); await p.api(`/records/${id}`, { action: "approve", comment: "" }); };
  const A = await file("ISF_05.02.01-02", `IRB approval ${run}`); await approve(A);
  const B = await file("ISF_03.02.01-08", `Signed ICF 001 ${run}`); await approve(B);
  await file("ISF_07.03.01-01", `IB acknowledgement ${run}`);

  browser = await chromium.launch({ channel: "chrome" });
  const site = await (await browser.newContext({ viewport: { width: 1500, height: 1000 } })).newPage();
  const visitor = await (await browser.newContext({ viewport: { width: 1500, height: 1000 } })).newPage();
  const errors = [];
  for (const pg of [site, visitor]) {
    pg.on("pageerror", (e) => errors.push(e.message));
    pg.on("dialog", (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });
  }

  // 1. The coordinator creates a link.
  await site.goto(`${BASE}/site360/login`, { waitUntil: "networkidle", timeout: 180000 });
  await site.fill('input[type="email"]', coord.email);
  await site.fill('input[type="password"]', coord.password);
  await site.getByRole("button", { name: /sign in/i }).first().click();
  await site.waitForURL((u) => !u.pathname.endsWith("/login"), { timeout: 90000 });
  await site.goto(`${BASE}/site360/isf?study=${studyId}`, { waitUntil: "networkidle", timeout: 120000 });
  await site.locator("aside").getByRole("button", { name: "Inspections" }).waitFor({ timeout: 120000 });
  await site.locator("aside").getByRole("button", { name: "Inspections" }).click();
  await site.getByText("No inspection links yet").waitFor({ timeout: 60000 });
  check(true, "Inspections panel shows the empty state");
  await site.getByRole("button", { name: "New link" }).click();
  const dlg = site.locator('div[role="dialog"][aria-label="New inspection link"]');
  check(await dlg.getByRole("button", { name: "Create link" }).isDisabled(), "Create link disabled until the form is valid");
  await dlg.getByLabel("Visitor name").fill("Mona Monitor");
  await dlg.getByLabel("Organisation").fill("Acme CRO");
  await dlg.getByLabel("Email").fill(`mona-${run}@example.test`);
  await dlg.locator("textarea").first().fill("Remote monitoring visit 3");
  check(await dlg.getByText("What happens next:").isVisible(), "dialog explains what happens next");
  check(await dlg.getByText("Only the PI can include them.").isVisible(), "restricted sections explained; only the PI can include them");
  await shot(site, "1-new-link");
  await dlg.getByRole("button", { name: "Create link" }).click();
  await site.getByText("Link created").waitFor({ timeout: 30000 });
  const link = await site.getByLabel("Link", { exact: true }).inputValue();
  const code = await site.getByLabel("Access code", { exact: true }).inputValue();
  check(/\/site360\/isf\/inspect#t=/.test(link) && /^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(code), "link and access code shown once");
  check(await site.getByText("by two different routes").isVisible(), "without email set up, tells the site to send link and code separately");
  await site.getByRole("row", { name: /Open link for Mona Monitor/ }).waitFor({ timeout: 30000 });
  check(true, "link listed");
  await shot(site, "2-created");

  // 2. The visitor opens it: wrong code first, then the right one.
  await visitor.goto(link, { waitUntil: "networkidle", timeout: 120000 });
  check(!visitor.url().includes("#t="), "token removed from the address bar");
  await visitor.getByLabel("Access code").fill("AAAA-AAAA");
  await visitor.getByRole("button", { name: "Open the ISF" }).click();
  await visitor.getByText("The access code is not correct").waitFor({ timeout: 30000 });
  check(true, "wrong code refused");
  await visitor.getByLabel("Access code").fill(code);
  await visitor.getByRole("button", { name: "Open the ISF" }).click();
  await visitor.getByText(/Read-only · Mona Monitor \(Monitor\)/).waitFor({ timeout: 30000 });
  check(true, "visitor is in, read-only banner shown");
  await visitor.getByRole("button", { name: /05 IRB or IEC/ }).click();
  check(await visitor.getByRole("button", { name: new RegExp(`IRB approval ${run}`) }).isVisible(), "approved record shown under its placeholder");
  await visitor.getByRole("button", { name: /03 Participant Materials/ }).click();
  check(await visitor.getByText("Restricted: records are not shared through this link").isVisible(), "restricted section marked, records hidden");
  check(await visitor.getByText(`Signed ICF 001 ${run}`).count() === 0, "signed consent not shown");
  await shot(visitor, "3-index");
  await visitor.locator("aside").getByRole("button", { name: "Records" }).click();
  check(await visitor.getByText(`IB acknowledgement ${run}`).count() === 0, "draft not shown");
  await visitor.getByLabel("Search records").fill("IRB");
  await visitor.getByLabel("Search records").press("Enter");
  await visitor.getByRole("cell", { name: new RegExp(`IRB approval ${run}`) }).click();
  await visitor.getByText("SHA-256").waitFor({ timeout: 30000 });
  check(await visitor.getByRole("button", { name: /Download/ }).count() === 0, "view-only link has no download button");
  await shot(visitor, "4-record");
  await visitor.getByRole("button", { name: "Ask the site about this record" }).click();
  const ask = visitor.locator('div[role="dialog"][aria-label="New request"]');
  await ask.getByLabel("Type").selectOption("document");
  await ask.getByLabel("Subject").fill("Please share the IB acknowledgement");
  await ask.getByRole("button", { name: "Send request" }).click();
  await visitor.getByText("Waiting for the site").waitFor({ timeout: 30000 });
  check(true, "request sent and shown as waiting");

  // 3. The coordinator sees the activity and answers with the draft, adding it to the link.
  await site.reload({ waitUntil: "networkidle" });
  await site.locator("aside").getByRole("button", { name: /Inspections/ }).click();
  check(/1/.test(await site.locator("aside").getByRole("button", { name: /Inspections/ }).innerText()), "open request badge on Inspections");
  await site.getByRole("row", { name: /Open link for Mona Monitor/ }).click();
  await site.getByText("What the visitor did").waitFor({ timeout: 30000 });
  for (const ev of ["Signed in", "Wrong access code", "Opened the ISF Index", "Searched", "Opened a record", "Sent a request"]) {
    check(await site.getByRole("cell", { name: ev, exact: true }).first().isVisible(), `activity shows "${ev}"`);
  }
  await shot(site, "5-activity");
  await site.getByRole("button", { name: "Answer" }).click();
  const ans = site.locator('div[role="dialog"]').filter({ hasText: "Answer: Please share the IB acknowledgement" });
  await ans.locator("textarea").fill("Here is the draft acknowledgement");
  await ans.getByLabel("Attach a record").selectOption({ label: `ISF_07.03.01-01 IB acknowledgement ${run} (Draft)` });
  await ans.getByRole("button", { name: "Send answer" }).click();
  await ans.waitFor({ state: "detached", timeout: 30000 });
  check(await site.getByText("(added to the link)").waitFor({ timeout: 30000 }).then(() => true, () => false), "answer shows the record was added to the link");

  // 4. The visitor sees the answer and the shared record.
  await visitor.locator("aside").getByRole("button", { name: /Requests to the site/ }).click();
  await visitor.getByText("Here is the draft acknowledgement").waitFor({ timeout: 30000 });
  await visitor.reload({ waitUntil: "networkidle" });
  await visitor.locator("aside").getByRole("button", { name: "Records" }).click();
  await visitor.getByText(`IB acknowledgement ${run}`).waitFor({ timeout: 30000 });
  check(await visitor.getByText("Shared on request").isVisible(), "shared record marked as shared on request");

  // 5. The coordinator ends the link; the visitor is turned away.
  await site.getByRole("button", { name: "End link" }).click();
  const end = site.locator('div[role="dialog"][aria-label^="End the link"]');
  check(await end.getByRole("button", { name: "End link" }).isDisabled(), "End needs a reason");
  await end.locator("textarea").fill("Monitoring visit finished");
  await end.getByRole("button", { name: "End link" }).click();
  await end.waitFor({ state: "detached", timeout: 30000 });
  check(await site.getByText("Ended", { exact: true }).first().waitFor({ timeout: 30000 }).then(() => true, () => false), "link shown as ended");
  await visitor.locator("aside").getByRole("button", { name: "ISF Index" }).click();
  await visitor.reload({ waitUntil: "networkidle" });
  await visitor.getByLabel("Access code").fill(code);
  await visitor.getByRole("button", { name: "Open the ISF" }).click();
  await visitor.getByText("The site has ended this link").waitFor({ timeout: 30000 });
  check(true, "visitor turned away after the link ended");
  await shot(visitor, "6-ended");
  const { data: audit } = await svc.from("isf_audit_trail").select("action").eq("study_id", studyId);
  const actions = (audit ?? []).map((a) => a.action);
  check(actions.some((a) => a.startsWith("ISF inspection link created")) && actions.some((a) => a.startsWith("ISF inspection link ended"))
    && actions.some((a) => a.startsWith("ISF inspection request answered")), "created, answered and ended are in the ISF audit trail");
  check(errors.length === 0, `no page errors or dialogs${errors.length ? `: ${errors.join(" | ")}` : ""}`);
} catch (e) {
  console.error(e);
  failures.push(String(e?.message || e));
} finally {
  if (browser) await browser.close();
  // ISF rows are no-delete (GxP); only the logins are removed. The test organisation stays behind on DEV.
  for (const id of userIds) await svc.auth.admin.deleteUser(id);
}
console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL PASSED");
process.exit(failures.length ? 1 : 0);
