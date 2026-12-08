// Part 27: Trial Administrator as in the Baseline (USR-03), overdue-task notices (WFL-07), header tasks and notifications
// (PLT-03), display name (USR-01), study product and sponsor code (STU-01), Links column (NAV-05), designated certifiers
// (CCP-02), certification in exports (CCP-05), per-study thresholds (HLT-04) and AI flags on the QC task (QC-06).
import { createHash } from "node:crypto";
import JSZip from "jszip";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as submit from "@/app/api/v1/documents/[documentId]/submit/route";
import * as task from "@/app/api/v1/tasks/[taskId]/route";
import * as tasksCount from "@/app/api/v1/me/tasks-count/route";
import * as notices from "@/app/api/v1/me/notifications/route";
import * as certifiers from "@/app/api/v1/studies/[studyId]/certifiers/route";
import * as policy from "@/app/api/v1/studies/[studyId]/certification-policy/route";
import * as certify from "@/app/api/v1/documents/[documentId]/certify/route";
import * as thresholds from "@/app/api/v1/health-thresholds/route";
import * as health from "@/app/api/v1/studies/[studyId]/health/route";
import { requireUser } from "@/lib/api/auth";
import { buildPackage, type ExportJob } from "@/lib/api/exporter";
import { notifyOverdueTasks } from "@/lib/api/notify";
import { Fixtures, admin, apiRequest, call, type TestUser } from "./fixtures";

const fx = new Fixtures();
let org: string;
let lead: TestUser, qa: TestUser, qaSite: TestUser, cra: TestUser, trialAdmin: TestUser;
let study: { id: string; code: string };
let de: string, s1: string, s2: string;
let artifact: string;
let docId: string, taskId: string;
const paths: string[] = [];
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

async function seedDoc(title: string, scope: { country?: string; site?: string } = {}) {
  const bytes = new TextEncoder().encode(`%PDF-1.4 part27 ${title} ${fx.runId}`);
  const hash = sha(bytes);
  const path = `${org}/${study.code}/${hash}.pdf`;
  await admin().storage.from("Documents").upload(path, bytes, { upsert: true });
  paths.push(path);
  const { data, error } = await admin().from("documents").insert([{ org_id: org, user_id: lead.id, study_id: study.code, artifact_num: artifact, artifact_name: "Doc",
    status: "Draft", custom_file_name: title, file_path: path, file_name: `${title}.pdf`, file_type: "application/pdf", file_hash: hash,
    study_country_id: scope.country ?? null, study_site_id: scope.site ?? null }]).select("id").single();
  if (error) throw error;
  return data.id as string;
}

beforeAll(async () => {
  org = await fx.org("p27");
  lead = await fx.user("p27-lead", { orgId: org, role: "TMF Lead" });
  qa = await fx.user("p27-qa", { orgId: org, role: "Quality Assurance" });
  qaSite = await fx.user("p27-qasite", { orgId: org, role: "Quality Assurance" });
  cra = await fx.user("p27-cra", { orgId: org, role: "CRA" });
  trialAdmin = await fx.user("p27-ta", { orgId: org, role: "Trial Administrator" });
  study = await fx.study(org, "P27");
  for (const [u, r] of [[qa, "Quality Assurance"], [qaSite, "Quality Assurance"], [cra, "CRA"], [trialAdmin, "Trial Administrator"]] as const) await fx.member(org, study.code, u, r);
  const a = admin();
  const { error } = await lead.db.rpc("seed_study_tmf_config", { p_study_code: study.code });
  if (error) throw error;
  artifact = (await a.from("tmf_config").select("artifact_num").eq("study_id", study.code).eq("type", "artifact").eq("is_enabled", true).order("artifact_num").limit(1).single()).data!.artifact_num;
  const party = (await a.from("parties").insert([{ org_id: org, party_type: "site", name: `Site ${fx.runId}` }]).select("id").single()).data!.id;
  de = (await a.from("study_countries").insert([{ org_id: org, study_id: study.id, country_code: "DE" }]).select("id").single()).data!.id;
  s1 = (await a.from("study_sites").insert([{ org_id: org, study_id: study.id, study_country_id: de, site_number: "101", site_party_id: party, display_name: "Site 101", status: "ongoing" }]).select("id").single()).data!.id;
  s2 = (await a.from("study_sites").insert([{ org_id: org, study_id: study.id, study_country_id: de, site_number: "102", site_party_id: party, display_name: "Site 102", status: "ongoing" }]).select("id").single()).data!.id;
  await a.from("study_members").update({ site_ids: [s1] }).eq("study_id", study.code).eq("user_id", qaSite.id);
  docId = await seedDoc("Site 102 report", { country: de, site: s2 });
  const sub = await call(submit.POST, { token: lead.token, method: "POST", params: { documentId: docId }, body: {} });
  taskId = sub.body.task_id;
});

afterAll(async () => {
  const a = admin();
  await a.from("user_notifications").delete().eq("org_id", org);
  await a.from("ai_recommendations").delete().eq("org_id", org);
  await a.from("study_certifiers").delete().eq("org_id", org);
  await a.from("health_thresholds").delete().eq("org_id", org);
  await a.from("document_links").delete().eq("org_id", org);
  await a.from("document_tasks").delete().eq("org_id", org);
  await a.from("document_file_versions").delete().eq("org_id", org);
  await a.from("documents").delete().eq("org_id", org);
  if (paths.length) await a.storage.from("Documents").remove(paths);
  await fx.cleanup();
});

describe("Trial Administrator (USR-03)", () => {
  it("reads documents and decides deletions, but does not upload or submit", async () => {
    const perm = async (p: string) => (await trialAdmin.db.rpc("has_org_permission", { p_org_id: org, p_permission: p })).data;
    expect(await perm("view_document")).toBe(true);
    expect(await perm("delete_document")).toBe(true);
    expect(await perm("upload_document")).toBe(false);
    expect(await perm("submit_document")).toBe(false);
    expect(await perm("approve_document")).toBe(false);
  });
});

describe("overdue tasks and the header (WFL-07, PLT-03)", () => {
  it("an overdue task is notified once, only to people who can work it and see its document", async () => {
    await admin().from("document_tasks").update({ due_at: new Date(Date.now() - 2 * 86400000).toISOString() }).eq("id", taskId);
    const r = await notifyOverdueTasks(500);
    expect(r.tasks).toBeGreaterThanOrEqual(1);
    const { data } = await admin().from("user_notifications").select("user_id, kind, task_id").eq("task_id", taskId);
    const users = (data ?? []).map((n) => n.user_id);
    expect(users).toEqual(expect.arrayContaining([lead.id, qa.id]));
    expect(users).not.toContain(qaSite.id);   // limited to site 101; the document is at site 102
    expect(users).not.toContain(cra.id);      // cannot approve
    const again = await notifyOverdueTasks(500);
    expect((await admin().from("user_notifications").select("id").eq("task_id", taskId)).data).toHaveLength(data!.length);
    void again;
  });

  it("the header counts open and overdue tasks and lists the user's own notifications", async () => {
    expect((await call(tasksCount.GET, { token: qa.token })).body).toMatchObject({ open: 1, overdue: 1 });
    expect((await call(tasksCount.GET, { token: qaSite.token })).body).toMatchObject({ open: 0 });
    const mine = await call(notices.GET, { token: qa.token });
    expect(mine.body.unread).toBe(1);
    expect(mine.body.data[0]).toMatchObject({ kind: "task_overdue", panel: "tasks" });
    expect((await call(notices.GET, { token: cra.token })).body.data).toEqual([]);
    expect((await call(notices.POST, { token: cra.token, method: "POST", body: { all: true } })).status).toBe(200);
    expect((await call(notices.GET, { token: qa.token })).body.unread).toBe(1);
    expect((await call(notices.POST, { token: qa.token, method: "POST", body: { ids: [mine.body.data[0].id] } })).status).toBe(200);
    expect((await call(notices.GET, { token: qa.token })).body.unread).toBe(0);
  });
});

describe("display name, study fields and the Links column (USR-01, STU-01, NAV-05)", () => {
  it("a user sets their own display name; others cannot", async () => {
    expect((await cra.db.from("user_roles").update({ display_name: "Cara" }).eq("user_id", cra.id).select("display_name").single()).data?.display_name).toBe("Cara");
    const other = await cra.db.from("user_roles").update({ display_name: "Hacked" }).eq("user_id", qa.id).select();
    expect(other.data ?? []).toEqual([]);
  });

  it("studies carry a product and a sponsor code", async () => {
    const ok = await admin().from("studies").update({ product_name: "OIL-101", sponsor_code: "ACME" }).eq("id", study.id).select("product_name, sponsor_code").single();
    expect(ok.data).toEqual({ product_name: "OIL-101", sponsor_code: "ACME" });
    expect((await admin().from("studies").update({ sponsor_code: "bad code!" }).eq("id", study.id)).error).not.toBeNull();
  });

  it("the Navigator counts each document's active links", async () => {
    const other = await seedDoc("Linked plan");
    await admin().from("document_links").insert([{ org_id: org, study_id: study.id, from_document_id: other, to_document_id: docId, link_type: "relates_to" }]);
    const { data } = await lead.db.from("navigator_items").select("document_id, link_count").eq("org_id", org).eq("kind", "document");
    expect(data!.find((r) => r.document_id === docId)?.link_count).toBe(1);
  });
});

describe("designated certifiers and certification in exports (CCP-02, CCP-05)", () => {
  const body = (pw: string) => ({ method: "paper_scan", source_description: "Wet-ink original in site file", checks: { page_count: true, legible: true, complete: true, unaltered: true }, password: pw });
  let certDoc: string;
  it("only designated certifiers may certify once the study requires it", async () => {
    certDoc = await seedDoc("Signed consent");
    const noOne = await call(policy.PUT, { token: lead.token, method: "PUT", params: { studyId: study.id }, body: { designated_only: true, reason: "SOP" } });
    expect(noOne.status).toBe(400);
    expect((await call(certifiers.POST, { token: cra.token, method: "POST", params: { studyId: study.id }, body: { user_id: qa.id, reason: "Certifier" } })).status).toBe(403);
    expect((await call(certifiers.POST, { token: lead.token, method: "POST", params: { studyId: study.id }, body: { user_id: qa.id, reason: "QA certifies copies" } })).status).toBe(201);
    expect((await call(policy.PUT, { token: lead.token, method: "PUT", params: { studyId: study.id }, body: { designated_only: true, reason: "Per SOP-12" } })).status).toBe(200);
    // The owner (lead) is not a designated certifier any more.
    expect((await call(certify.POST, { token: lead.token, method: "POST", params: { documentId: certDoc }, body: body(lead.password) })).status).toBe(404);
    expect((await call(certify.POST, { token: qa.token, method: "POST", params: { documentId: certDoc }, body: body(qa.password) })).status).toBe(201);
    const list = await call(certifiers.GET, { token: cra.token, params: { studyId: study.id } });
    expect(list.body).toMatchObject({ designated_only: true, certifiers: [expect.objectContaining({ user_id: qa.id })] });
    const { data: audit } = await admin().from("audit_trail").select("action").eq("org_id", org).eq("action", "Certification policy changed");
    expect(audit).toHaveLength(1);
  });

  it("the export metadata states each file's certification", async () => {
    const ctx = await requireUser(apiRequest("/x", { token: lead.token }));
    const job = { id: "00000000-0000-0000-0000-000000000027", org_id: org, study_id: study.id, kind: "zip", status: "running", options: { scope: "current" }, requested_by: lead.id } as ExportJob;
    const pkg = await buildPackage(ctx, job, { allVersions: false });
    // Fix 11: metadata.xlsx is a package-level file, added to the last part when the package is completed.
    const sheet = pkg.extras.find((e) => e.path.endsWith("metadata.xlsx"))!;
    const inner = await JSZip.loadAsync(sheet.data as Uint8Array);
    const xml = (await Promise.all(Object.keys(inner.files).filter((n) => n.startsWith("xl/") && !inner.files[n].dir).map((n) => inner.file(n)!.async("string")))).join("");
    expect(xml).toContain("Certified copy");
    expect(xml).toContain("Certified as a true copy of the original");
  });
});

describe("per-study thresholds and AI flags on the QC task (HLT-04, QC-06)", () => {
  it("a study's own threshold wins over the organisation's", async () => {
    expect((await call(thresholds.PUT, { token: qa.token, method: "PUT", body: { indicator: "open_findings", amber: 0, red: 0, reason: "Strict everywhere" } })).status).toBe(200);
    expect((await call(thresholds.PUT, { token: qa.token, method: "PUT", body: { indicator: "open_findings", amber: 50, red: 100, study_id: study.id, reason: "Pilot study" } })).status).toBe(200);
    const ts = await thresholds.GET(apiRequest(`/api/v1/health-thresholds?study_id=${study.id}`, { token: cra.token }));
    const ind = (await ts.json()).indicators.find((i: { key: string }) => i.key === "open_findings");
    expect(ind).toMatchObject({ amber: 50, red: 100, scope: "study" });
    const h = await call(health.GET, { token: lead.token, params: { studyId: study.id } });
    const dims = JSON.stringify(h.body);
    expect(dims).toContain("open_findings");
  });

  it("the reviewer sees the AI pre-QC flags recorded for the document", async () => {
    const { data: ver } = await admin().from("documents").select("file_hash").eq("id", docId).single();
    await admin().from("ai_recommendations").insert([{ org_id: org, study_id: study.id, feature: "pre_qc_checks", document_id: docId, file_hash: ver!.file_hash,
      model: "claude-test", model_version: "1", prompt_version: "preqc-v1", output: { flags: [{ check: "unsigned", severity: "high", detail: "Signature block empty", pages: [3] }] }, requested_by: lead.id }]);
    const r = await call(task.GET, { token: qa.token, params: { taskId } });
    expect(r.body.ai_flags).toMatchObject({ flags: [expect.objectContaining({ detail: "Signature block empty", pages: [3] })], same_file: true });
  });
});
