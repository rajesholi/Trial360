// Part 68a/68b: Site360 source document builder (DEV only). Plan per study and site; drafts saved whole with a
// row_version; only the study's PI approves (password re-check); approved content is frozen even for the service
// role; worksheets as PDF; filing into the ISF as Draft records (a later version files as a new ISF record version);
// roles, other organisations and server-side audit entries.
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, apiRequest, call, type TestUser } from "./fixtures";
import * as root from "@/app/api/v1/site360/source-docs/route";
import { PUT as saveRoute } from "@/app/api/v1/site360/source-docs/versions/[versionId]/route";
import { POST as approveRoute } from "@/app/api/v1/site360/source-docs/versions/[versionId]/approve/route";
import { POST as discardRoute } from "@/app/api/v1/site360/source-docs/versions/[versionId]/discard/route";
import { GET as pdfRoute } from "@/app/api/v1/site360/source-docs/versions/[versionId]/pdf/route";
import { POST as fileRoute } from "@/app/api/v1/site360/source-docs/versions/[versionId]/file-to-isf/route";
import { POST as newDraftRoute } from "@/app/api/v1/site360/source-docs/plans/[planId]/new-draft/route";
import * as indexRoute from "@/app/api/v1/isf/index/route";
import { ASSESSMENT_LIBRARY, fromLibrary, type Content } from "@/lib/site360/sourceDocs";

const fx = new Fixtures();
const BUCKET = "isf-documents";
let org: string, otherOrg: string, siteId: string, otherSiteId: string;
let study: { id: string; code: string }, otherStudy: { id: string; code: string };
let coordinator: TestUser, pi: TestUser, auditor: TestUser, outsider: TestUser;
let planId: string, v1: string, v2: string;

const state = (u: TestUser, s = study.id) => root.GET(apiRequest(`/api/v1/site360/source-docs?study=${s}`, { token: u.token })).then(async (r) => ({ status: r.status, body: await r.json() }));
const start = (u: TestUser, body: unknown) => call(root.POST, { token: u.token, method: "POST", body });
const save = (u: TestUser, id: string, body: unknown) => call(saveRoute, { token: u.token, method: "PUT", body, params: { versionId: id } });
const approve = (u: TestUser, id: string, body: unknown) => call(approveRoute, { token: u.token, method: "POST", body, params: { versionId: id } });
const discard = (u: TestUser, id: string, body: unknown) => call(discardRoute, { token: u.token, method: "POST", body, params: { versionId: id } });
const fileIsf = (u: TestUser, id: string, body: unknown = {}) => call(fileRoute, { token: u.token, method: "POST", body, params: { versionId: id } });
const newDraft = (u: TestUser, id: string) => call(newDraftRoute, { token: u.token, method: "POST", params: { planId: id } });
const rowVersion = async (id: string) => (await admin().from("visit_plan_versions").select("row_version").eq("id", id).single()).data!.row_version as number;

function content(): Content {
  const vit = fromLibrary(ASSESSMENT_LIBRARY.find((l) => l.name === "Vital signs")!, []);
  const icf = fromLibrary(ASSESSMENT_LIBRARY.find((l) => l.name === "Informed consent")!, [vit.key]);
  return {
    assessments: [icf, vit],
    visits: [
      { key: "v1", code: "SCR", name: "Screening", day: -14, window_before: 14, window_after: 0, assessments: [icf.key, vit.key] },
      { key: "v2", code: "D1", name: "Day 1", day: 1, window_before: 0, window_after: 0, assessments: [vit.key] },
    ],
  };
}

beforeAll(async () => {
  org = await fx.org("p68-site", "Site");
  otherOrg = await fx.org("p68-other", "Site");
  coordinator = await fx.user("p68-coord", { orgId: org, role: "Site Coordinator" });
  pi = await fx.user("p68-pi", { orgId: org, role: "Investigator" });
  auditor = await fx.user("p68-aud", { orgId: org, role: "Auditor" });
  outsider = await fx.user("p68-out", { orgId: otherOrg, role: "Site Coordinator" });
  study = await fx.study(org, "p68");
  otherStudy = await fx.study(otherOrg, "p68o");
  const db = admin();
  siteId = (await db.from("sites").insert([{ org_id: org, site_name: `p68-${fx.runId}`, site_code: "101", pi_name: "Dr Pat Lee" }]).select("id").single()).data!.id;
  otherSiteId = (await db.from("sites").insert([{ org_id: otherOrg, site_name: `p68o-${fx.runId}` }]).select("id").single()).data!.id;
  await db.from("site_studies").insert([
    { org_id: org, site_id: siteId, study_id: study.id, status: "Active" },
    { org_id: otherOrg, site_id: otherSiteId, study_id: otherStudy.id, status: "Active" }]);
  const { error } = await db.from("study_members").insert([
    { org_id: org, study_id: study.id, user_id: coordinator.id, email: coordinator.email, full_name: "Coord", role: "CRC", is_active: true },
    { org_id: org, study_id: study.id, user_id: pi.id, email: pi.email, full_name: "PI", role: "PI", is_active: true }]);
  if (error) throw error;
});

afterAll(async () => {
  const db = admin();
  const { data } = await db.from("isf_upload_receipts").select("path").eq("site_id", siteId);
  if (data?.length) await db.storage.from(BUCKET).remove(data.map((x) => x.path));
  // Plans, versions and filings can't be deleted (D214); they stay on DEV with their site as test evidence.
  await db.from("site_studies").delete().in("site_id", [siteId, otherSiteId]);
  await fx.cleanup();
});

describe("starting and reading", () => {
  it("is refused without a sign-in and for another organisation's study", async () => {
    const r = await root.GET(apiRequest(`/api/v1/site360/source-docs?study=${study.id}`, {}));
    expect(r.status).toBe(401);
    expect((await state(outsider)).status).toBe(404);
  });

  it("shows no plan yet, and who may write and approve", async () => {
    const c = await state(coordinator);
    expect(c.status).toBe(200);
    expect(c.body.plan).toBeNull();
    expect(c.body.can).toEqual({ write: true, approve: false });
    expect((await state(pi)).body.can.approve).toBe(true);
    expect((await state(auditor)).body.can.write).toBe(false);
    expect(c.body.ai.enabled).toBe(false);
  });

  it("an auditor can't start; a coordinator starts an empty draft v1 once", async () => {
    expect((await start(auditor, { study: study.id, name: "Source docs" })).status).toBe(403);
    const r = await start(coordinator, { study: study.id, name: "Source docs P68", created_at: "2000-01-01" });
    expect(r.status).toBe(400); // unknown keys are refused (strict)
    const ok = await start(coordinator, { study: study.id, name: "Source docs P68" });
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({ status: "draft", version_no: 1, site_id: siteId });
    v1 = ok.body.id; planId = ok.body.plan_id;
    expect((await start(coordinator, { study: study.id, name: "Again" })).status).toBe(409);
    const { data: a } = await admin().from("site360_audit_trail").select("action, actor_id").eq("entity_id", planId);
    expect(a?.[0]).toMatchObject({ action: "Source documents started", actor_id: coordinator.id });
  });
});

describe("editing the draft", () => {
  it("saves the whole content with the row_version and returns what blocks approval", async () => {
    const c = content();
    c.visits.push({ key: "v3", code: "ET", name: "Early termination", day: null, window_before: 0, window_after: 0, assessments: [] });
    const r = await save(coordinator, v1, { content: c, row_version: await rowVersion(v1), protocol_label: "v1.0" });
    expect(r.status).toBe(200);
    expect(r.body.version.row_version).toBe(2);
    expect(r.body.problems).toContain("Visit ET has no assessments");
  });

  it("refuses a stale row_version, bad content, a protocol from elsewhere, and an auditor", async () => {
    expect((await save(coordinator, v1, { content: content(), row_version: 1 })).status).toBe(409);
    expect((await save(coordinator, v1, { content: { visits: "x", assessments: [] }, row_version: await rowVersion(v1) })).status).toBe(400);
    expect((await save(coordinator, v1, { content: content(), row_version: await rowVersion(v1), protocol_record_id: crypto.randomUUID() })).status).toBe(400);
    expect((await save(auditor, v1, { content: content(), row_version: await rowVersion(v1) })).status).toBe(403);
    expect((await save(outsider, v1, { content: content(), row_version: await rowVersion(v1) })).status).toBe(404);
  });

  it("browsers can't write the tables directly", async () => {
    const upd = await coordinator.db.from("visit_plan_versions").update({ status: "approved" }).eq("id", v1).select("id");
    expect(upd.data ?? []).toHaveLength(0);
    const ins = await coordinator.db.from("visit_plans").insert([{ org_id: org, site_id: siteId, study_id: study.id, name: "x" }]).select("id");
    expect(ins.error).not.toBeNull();
  });

  it("makes a draft PDF", async () => {
    const res = await pdfRoute(apiRequest(`/api/v1/site360/source-docs/versions/${v1}/pdf?visit=v1`, { token: auditor.token }), { params: Promise.resolve({ versionId: v1 }) });
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/pdf");
    expect(res.headers.get("Content-Disposition")).toMatch(/DRAFT/);
    expect(Buffer.from(await res.arrayBuffer()).subarray(0, 5).toString()).toBe("%PDF-");
  });
});

describe("approval", () => {
  it("only the PI approves; problems and a wrong password are refused", async () => {
    expect((await approve(coordinator, v1, { row_version: await rowVersion(v1), password: coordinator.password })).status).toBe(403);
    const blocked = await approve(pi, v1, { row_version: await rowVersion(v1), password: pi.password });
    expect(blocked.status).toBe(400);
    expect(blocked.body.error.message).toMatch(/ET has no assessments/);
    const c = content();
    c.visits[1].ai = { pages: [3], confirmed: false };
    await save(coordinator, v1, { content: c, row_version: await rowVersion(v1), protocol_label: "v1.0" });
    expect((await approve(pi, v1, { row_version: await rowVersion(v1), password: pi.password })).body.error.message).toMatch(/AI-drafted item/);
    c.visits[1].ai = { pages: [3], confirmed: true };
    await save(coordinator, v1, { content: c, row_version: await rowVersion(v1), protocol_label: "v1.0" });
    expect((await approve(pi, v1, { row_version: await rowVersion(v1), password: "wrong-password" })).status).toBe(400);
    expect((await approve(pi, v1, { row_version: 1, password: pi.password })).status).toBe(409);
  });

  it("the PI approves with the password; who, when and the meaning are recorded by the server", async () => {
    const r = await approve(pi, v1, { row_version: await rowVersion(v1), password: pi.password });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ status: "approved", approved_by: pi.id, approved_by_email: pi.email });
    expect(Math.abs(Date.now() - new Date(r.body.approved_at).getTime())).toBeLessThan(120_000);
    const { data: a } = await admin().from("site360_audit_trail").select("action, new_value").eq("entity_id", v1).eq("action", "Source documents approved by PI");
    expect(a?.[0]?.new_value).toMatch(/I approve these source documents/);
  });

  it("approved content is frozen, even for the service role, and versions can't be deleted", async () => {
    const upd = await admin().from("visit_plan_versions").update({ content: { visits: [], assessments: [] } }).eq("id", v1);
    expect(upd.error?.message).toMatch(/cannot be changed/);
    expect((await save(coordinator, v1, { content: content(), row_version: await rowVersion(v1) })).status).toBe(409);
    const del = await admin().from("visit_plan_versions").delete().eq("id", v1);
    expect(del.error?.message).toMatch(/cannot be deleted/);
  });
});

describe("filing in the ISF", () => {
  let recordId: string;

  it("explains when the ISF is not started", async () => {
    const r = await fileIsf(coordinator, v1);
    expect(r.status).toBe(400);
    expect(r.body.error.message).toMatch(/has not been started/);
  });

  it("files one Draft record per visit in Site Level Source Data Worksheet, with the stored bytes logged", async () => {
    const started = await call(indexRoute.POST, { token: coordinator.token, method: "POST", body: { site_id: siteId, study_id: study.id } });
    if (started.status !== 201 && started.status !== 200) throw new Error(`start ISF ${JSON.stringify(started.body)}`);
    const r = await fileIsf(coordinator, v1);
    expect(r.status).toBe(201);
    expect(r.body.filed).toHaveLength(2);
    recordId = r.body.filed.find((f: { visit_key: string }) => f.visit_key === "v1").record_id;
    const { data: doc } = await admin().from("isf_documents").select("status, version_no, subartifact_code, record_label, file_path, file_hash").eq("id", recordId).single();
    expect(doc).toMatchObject({ status: "Draft", version_no: 1, subartifact_code: "ISF_13.03.03-05", record_label: "SCR" });
    const { data: blob } = await admin().storage.from(BUCKET).download(doc!.file_path);
    const hash = createHash("sha256").update(Buffer.from(await blob!.arrayBuffer())).digest("hex");
    expect(hash).toBe(doc!.file_hash);
    const { data: log } = await admin().from("visit_plan_isf_filings").select("visit_key, file_hash, filed_by").eq("version_id", v1);
    expect(log).toHaveLength(2);
    expect(log!.find((l) => l.visit_key === "v1")).toMatchObject({ file_hash: hash, filed_by: coordinator.id });
    expect((await fileIsf(coordinator, v1)).body.filed.every((f: { already: boolean }) => f.already)).toBe(true);
  });

  it("a new draft copies the approved version; once approved, the old one retires and refiling adds an ISF version", async () => {
    const d = await newDraft(coordinator, planId);
    expect(d.status).toBe(201);
    expect(d.body).toMatchObject({ version_no: 2, status: "draft", protocol_label: "v1.0" });
    v2 = d.body.id;
    expect((await newDraft(coordinator, planId)).status).toBe(409);
    const c = content();
    c.assessments[1].fields[0].label = "Time of measurement";
    await save(coordinator, v2, { content: c, row_version: await rowVersion(v2), protocol_label: "v2.0" });
    expect((await approve(pi, v2, { row_version: await rowVersion(v2), password: pi.password })).status).toBe(200);
    const { data: old } = await admin().from("visit_plan_versions").select("status, retired_at").eq("id", v1).single();
    expect(old!.status).toBe("retired");
    const r = await fileIsf(coordinator, v2, { visit_keys: ["v1"] });
    expect(r.status).toBe(201);
    expect(r.body.filed[0]).toMatchObject({ record_id: recordId, version_no: 2 });
    expect((await fileIsf(coordinator, v1)).status).toBe(409);
  });

  it("a draft is discarded with a reason and stays in the history", async () => {
    const d = await newDraft(coordinator, planId);
    expect((await discard(coordinator, d.body.id, { reason: "x" })).status).toBe(400);
    const r = await discard(coordinator, d.body.id, { reason: "Started by mistake" });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ status: "discarded", discard_reason: "Started by mistake" });
    const s = await state(auditor);
    expect(s.body.versions.map((v: { status: string }) => v.status)).toEqual(["discarded", "approved", "retired"]);
    expect(s.body.filings.length).toBe(3);
  });
});
