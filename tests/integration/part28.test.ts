// Part 28: oversight selection, sample, review tasks and queries (OVS-02/03/04), a document's own step plan and
// Sync with File Plan (WFL-03), group task members (WFL-06), health by zone and artifact (HLT-03), snapshots per
// country and site (HLT-06) and the signature matrix (SIG-04).
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as oversight from "@/app/api/v1/studies/[studyId]/oversight/route";
import * as preview from "@/app/api/v1/studies/[studyId]/oversight/preview/route";
import * as initiate from "@/app/api/v1/oversight/[activityId]/initiate/route";
import * as reviews from "@/app/api/v1/oversight/[activityId]/reviews/route";
import * as completeOversight from "@/app/api/v1/oversight/[activityId]/complete/route";
import * as completeReview from "@/app/api/v1/oversight-reviews/[reviewId]/complete/route";
import * as closeQuery from "@/app/api/v1/oversight-queries/[queryId]/close/route";
import * as intake from "@/app/api/v1/studies/[studyId]/intake/route";
import * as intakeItem from "@/app/api/v1/studies/[studyId]/intake/[itemId]/route";
import * as fileItem from "@/app/api/v1/studies/[studyId]/intake/[itemId]/file/route";
import * as submit from "@/app/api/v1/documents/[documentId]/submit/route";
import * as syncPlan from "@/app/api/v1/documents/[documentId]/sync-file-plan/route";
import * as document from "@/app/api/v1/documents/[documentId]/route";
import * as task from "@/app/api/v1/tasks/[taskId]/route";
import * as health from "@/app/api/v1/studies/[studyId]/health/route";
import * as qcConfig from "@/app/api/v1/qc-config/route";
import { snapshotScopes, studyHealth } from "@/lib/api/health";
import { Fixtures, admin, call, type TestUser } from "./fixtures";

const fx = new Fixtures();
let org: string;
let lead: TestUser, qa: TestUser, cra: TestUser;
let study: { id: string; code: string };
let de: string, s1: string;
let artifact: string, zone: string;
const paths: string[] = [];
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const pdf = (label: string) => new TextEncoder().encode(`%PDF-1.4 part28 ${label} ${fx.runId}`);

async function seedDoc(title: string, status: "Approved" | "Draft", scope: { country?: string; site?: string } = {}) {
  const bytes = pdf(title);
  const hash = sha(bytes);
  const path = `${org}/${study.code}/${hash}.pdf`;
  await admin().storage.from("Documents").upload(path, bytes, { upsert: true });
  paths.push(path);
  const { data, error } = await admin().from("documents").insert([{ org_id: org, user_id: lead.id, study_id: study.code, artifact_num: artifact, artifact_name: "Doc",
    status, ...(status === "Approved" ? { approved_at: new Date().toISOString(), approved_by: "seed@example.test" } : {}),
    custom_file_name: title, file_path: path, file_name: `${title}.pdf`, file_type: "application/pdf", file_hash: hash,
    study_country_id: scope.country ?? null, study_site_id: scope.site ?? null }]).select("id").single();
  if (error) throw error;
  return data.id as string;
}

async function receive(u: TestUser, label: string) {
  const bytes = pdf(label);
  const hash = sha(bytes);
  const path = `${org}/${study.code}/${hash}.pdf`;
  await u.db.storage.from("Documents").upload(path, bytes);
  paths.push(path);
  const r = await call(intake.POST, { token: u.token, method: "POST", params: { studyId: study.id }, body: { file_path: path, file_name: `${label}.pdf`, file_type: "application/pdf", file_size_bytes: bytes.length, file_hash: hash } });
  if (r.status !== 201) throw new Error(JSON.stringify(r.body));
  return r.body as { id: string; row_version: number };
}

beforeAll(async () => {
  org = await fx.org("p28");
  lead = await fx.user("p28-lead", { orgId: org, role: "TMF Lead" });
  qa = await fx.user("p28-qa", { orgId: org, role: "Quality Assurance" });
  cra = await fx.user("p28-cra", { orgId: org, role: "CRA" });
  study = await fx.study(org, "P28");
  for (const [u, r] of [[qa, "Quality Assurance"], [cra, "CRA"]] as const) await fx.member(org, study.code, u, r);
  const a = admin();
  const { error } = await lead.db.rpc("seed_study_tmf_config", { p_study_code: study.code });
  if (error) throw error;
  artifact = (await a.from("tmf_config").select("artifact_num").eq("study_id", study.code).eq("type", "artifact").eq("is_enabled", true).order("artifact_num").limit(1).single()).data!.artifact_num;
  zone = artifact.slice(0, 2);
  const party = (await a.from("parties").insert([{ org_id: org, party_type: "site", name: `Site ${fx.runId}` }]).select("id").single()).data!.id;
  de = (await a.from("study_countries").insert([{ org_id: org, study_id: study.id, country_code: "DE" }]).select("id").single()).data!.id;
  s1 = (await a.from("study_sites").insert([{ org_id: org, study_id: study.id, study_country_id: de, site_number: "101", site_party_id: party, display_name: "Site 101", status: "ongoing" }]).select("id").single()).data!.id;
  for (const t of ["Final A", "Final B", "Final C"]) await seedDoc(t, "Approved");
  await seedDoc("Final site", "Approved", { country: de, site: s1 });
  await seedDoc("Draft D", "Draft");
});

afterAll(async () => {
  const a = admin();
  await a.from("oversight_queries").delete().eq("org_id", org);
  await a.from("oversight_reviews").delete().eq("org_id", org);
  await a.from("oversight_activities").delete().eq("org_id", org);
  await a.from("health_snapshots").delete().eq("org_id", org);
  await a.from("document_tasks").delete().eq("org_id", org);
  await a.from("document_file_versions").delete().eq("org_id", org);
  await a.from("intake_items").delete().eq("org_id", org);
  await a.from("documents").delete().eq("org_id", org);
  if (paths.length) await a.storage.from("Documents").remove(paths);
  await fx.cleanup();
});

describe("oversight selection, sample and review tasks (OVS-02/03/04)", () => {
  let activity: string;
  const criteria = { zones: [zone], artifacts: [], levels: ["study"], countries: [], sites: [], statuses: ["Approved"] };

  it("Check targeted artifacts counts matching documents and the sample, for quality leads only", async () => {
    const body = { criteria: { ...criteria, zones: [artifact.slice(0, 2)] }, sample_percent: 50 };
    expect((await call(preview.POST, { token: cra.token, method: "POST", params: { studyId: study.id }, body })).status).toBe(403);
    const r = await call(preview.POST, { token: qa.token, method: "POST", params: { studyId: study.id }, body });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ matching: 3, sample: 2 });   // study level only, Final only: the site document and the Draft are left out
    const any = await call(preview.POST, { token: qa.token, method: "POST", params: { studyId: study.id }, body: { criteria: { ...body.criteria, levels: [] }, sample_percent: 100 } });
    expect(any.body).toEqual({ matching: 4, sample: 4 });
  });

  it("an activity records rationale type, description, duration, criteria and sample", async () => {
    const r = await call(oversight.POST, { token: qa.token, method: "POST", params: { studyId: study.id }, body: {
      title: "Q4 essential documents review", activity_type: "tmf_review", rationale: "Pre-inspection check", rationale_type: "planned",
      description: "Half of the study-level Final records", review_days: 7, criteria: { ...criteria, zones: [artifact.slice(0, 2)] }, sample_percent: 50,
      assignees: [qa.id, cra.id] } });
    expect(r.status).toBe(201);
    activity = r.body.id;
    const list = await call(oversight.GET, { token: cra.token, params: { studyId: study.id } });
    expect(list.body.data[0]).toMatchObject({ id: activity, rationale_type: "planned", review_days: 7, sample_percent: 50, initiated_at: null, reviews_total: 0 });
  });

  it("Initiate draws the sample once, shares it among the assignees and freezes the selection", async () => {
    expect((await call(initiate.POST, { token: cra.token, method: "POST", params: { activityId: activity } })).status).toBe(403);
    const r = await call(initiate.POST, { token: qa.token, method: "POST", params: { activityId: activity } });
    expect(r.status).toBe(200);
    expect(r.body.sampled).toBe(2);
    const again = await call(initiate.POST, { token: qa.token, method: "POST", params: { activityId: activity } });
    expect(again.status).toBeGreaterThanOrEqual(400);
    const { data: rows } = await admin().from("oversight_reviews").select("assignee, due_at, status").eq("activity_id", activity);
    expect(rows).toHaveLength(2);
    expect(new Set(rows!.map((x) => x.assignee))).toEqual(new Set([qa.id, cra.id]));
    const days = (Date.parse(rows![0].due_at) - Date.now()) / 86400000;
    expect(days).toBeGreaterThan(6.9);
    expect(days).toBeLessThan(7.1);
    const { data: act } = await admin().from("oversight_activities").select("status, initiated_by").eq("id", activity).single();
    expect(act).toMatchObject({ status: "in_review", initiated_by: qa.id });
    const { error } = await admin().from("oversight_activities").update({ sample_percent: 100 }).eq("id", activity);
    expect(error?.message).toMatch(/cannot change/);
    const { error: e2 } = await qa.db.from("oversight_reviews").insert([{ org_id: org, study_id: study.id, activity_id: activity, document_id: activity, assignee: qa.id, due_at: new Date().toISOString() }]);
    expect(e2).not.toBeNull();
  });

  it("reviews record no issue or a finding; a finding raises a query; completion waits for both", async () => {
    const list = await call(reviews.GET, { token: cra.token, params: { activityId: activity } });
    expect(list.status).toBe(200);
    const mine = list.body.reviews.find((r: { mine: boolean }) => r.mine);
    const theirs = list.body.reviews.find((r: { mine: boolean }) => !r.mine);
    expect(mine.document.title).toMatch(/^Final [ABC]$/);

    const early = await call(completeOversight.POST, { token: qa.token, method: "POST", params: { activityId: activity }, body: { outcome: "All fine", password: qa.password } });
    expect(early.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(early.body)).toMatch(/reviewed first/);

    expect((await call(completeReview.POST, { token: cra.token, method: "POST", params: { reviewId: theirs.id }, body: { outcome: "no_issue" } })).status).toBeGreaterThanOrEqual(400);
    expect((await call(completeReview.POST, { token: cra.token, method: "POST", params: { reviewId: mine.id }, body: { outcome: "finding", comment: "" } })).status).toBeGreaterThanOrEqual(400);
    expect((await call(completeReview.POST, { token: cra.token, method: "POST", params: { reviewId: mine.id }, body: { outcome: "no_issue" } })).status).toBe(200);
    expect((await call(completeReview.POST, { token: cra.token, method: "POST", params: { reviewId: mine.id }, body: { outcome: "no_issue" } })).status).toBeGreaterThanOrEqual(400);
    expect((await call(completeReview.POST, { token: qa.token, method: "POST", params: { reviewId: theirs.id }, body: { outcome: "finding", comment: "Signature page missing" } })).status).toBe(200);

    const after = await call(reviews.GET, { token: qa.token, params: { activityId: activity } });
    expect(after.body.queries).toHaveLength(1);
    expect(after.body.queries[0]).toMatchObject({ status: "open", body: "Signature page missing", document_id: theirs.document_id });
    const blocked = await call(completeOversight.POST, { token: qa.token, method: "POST", params: { activityId: activity }, body: { outcome: "All fine", password: qa.password } });
    expect(JSON.stringify(blocked.body)).toMatch(/Close every oversight query/);

    const q = after.body.queries[0].id;
    expect((await call(closeQuery.POST, { token: cra.token, method: "POST", params: { queryId: q }, body: { note: "x" } })).status).toBe(400);
    expect((await call(closeQuery.POST, { token: cra.token, method: "POST", params: { queryId: q }, body: { note: "Page added by the site" } })).status).toBe(200);
    const done = await call(completeOversight.POST, { token: qa.token, method: "POST", params: { activityId: activity }, body: { outcome: "One finding, resolved", password: qa.password } });
    expect(done.status).toBe(200);

    const { data: audit } = await admin().from("audit_trail").select("action").eq("org_id", org).in("action", ["Oversight initiated", "Oversight review recorded", "Oversight query closed"]);
    expect(audit!.map((x) => x.action).sort()).toEqual(["Oversight initiated", "Oversight query closed", "Oversight review recorded", "Oversight review recorded"]);
  });
});

describe("a document's own step plan and Sync with File Plan (WFL-03)", () => {
  const plan = [{ step_type: "inbound_qc", assignee_role: "Quality Assurance", duration_days: 9 }];
  let docA: string, docB: string;

  it("the plan is checked, saved on the intake item and filed onto the document", async () => {
    const item = await receive(cra, "own plan");
    const base = { studyId: study.id, itemId: item.id };
    const bad = await call(intakeItem.PATCH, { token: cra.token, method: "PATCH", params: base, body: { row_version: item.row_version, artifact_num: artifact,
      planned_steps: [{ step_type: "inbound_qc", assignee_role: "CRA", duration_days: 3 }] } });
    expect(JSON.stringify(bad.body)).toMatch(/cannot approve/);
    const order = await call(intakeItem.PATCH, { token: cra.token, method: "PATCH", params: base, body: { row_version: item.row_version, artifact_num: artifact,
      planned_steps: [...plan, { step_type: "collaboration", assignee_role: null, duration_days: 2 }] } });
    expect(JSON.stringify(order.body)).toMatch(/come before the QC steps/);
    const ok = await call(intakeItem.PATCH, { token: cra.token, method: "PATCH", params: base, body: { row_version: item.row_version, artifact_num: artifact, planned_steps: plan } });
    expect(ok.status).toBe(200);
    expect(ok.body.planned_steps).toEqual(plan);
    const filed = await call(fileItem.POST, { token: cra.token, method: "POST", params: base });
    expect(filed.status).toBe(201);
    docA = filed.body.document_id;
    expect((await call(document.GET, { token: cra.token, params: { documentId: docA } })).body.planned_steps).toEqual(plan);
  });

  it("submitting uses the document's plan, not the File Plan", async () => {
    const sub = await call(submit.POST, { token: cra.token, method: "POST", params: { documentId: docA }, body: {} });
    expect(sub.status).toBe(200);
    const { data: t } = await admin().from("document_tasks").select("task_type, assignee_role, due_at").eq("id", sub.body.task_id).single();
    expect(t).toMatchObject({ task_type: "inbound_qc", assignee_role: "Quality Assurance" });
    const days = (Date.parse(t!.due_at) - Date.now()) / 86400000;
    expect(days).toBeGreaterThan(8.9);
    expect(days).toBeLessThan(9.1);
    // Not a Draft any more: the plan is fixed.
    expect((await call(syncPlan.POST, { token: cra.token, method: "POST", params: { documentId: docA }, body: { reason: "Back to standard" } })).status).toBeGreaterThanOrEqual(400);
    const { error } = await admin().from("documents").update({ planned_steps: null }).eq("id", docA);
    expect(error?.message).toMatch(/only while the document is a Draft/);
  });

  it("the group task lists each member who could work it (WFL-06)", async () => {
    const { data: t } = await admin().from("document_tasks").select("id").eq("document_id", docA).eq("status", "open").single();
    const r = await call(task.GET, { token: qa.token, params: { taskId: t!.id } });
    expect(r.status).toBe(200);
    expect(r.body.group).toEqual([expect.objectContaining({ user_id: qa.id, role: "Quality Assurance", outcome: "Open" })]);
  });

  it("Sync with File Plan drops a Draft's own plan, with a reason, audited", async () => {
    const item = await receive(cra, "sync plan");
    const base = { studyId: study.id, itemId: item.id };
    await call(intakeItem.PATCH, { token: cra.token, method: "PATCH", params: base, body: { row_version: item.row_version, artifact_num: artifact, planned_steps: plan } });
    docB = (await call(fileItem.POST, { token: cra.token, method: "POST", params: base })).body.document_id;
    expect((await call(syncPlan.POST, { token: cra.token, method: "POST", params: { documentId: docB }, body: { reason: "x" } })).status).toBe(400);
    expect((await call(syncPlan.POST, { token: cra.token, method: "POST", params: { documentId: docB }, body: { reason: "Use the standard plan" } })).status).toBe(200);
    expect((await call(document.GET, { token: cra.token, params: { documentId: docB } })).body.planned_steps).toBeNull();
    expect((await call(syncPlan.POST, { token: cra.token, method: "POST", params: { documentId: docB }, body: { reason: "Use the standard plan" } })).status).toBeGreaterThanOrEqual(400);
    const { data: audit } = await admin().from("audit_trail").select("action").eq("document_id", docB).eq("action", "Synced with File Plan");
    expect(audit).toHaveLength(1);
  });
});

describe("health by zone and artifact, and snapshots per country and site (HLT-03, HLT-06)", () => {
  it("TMF Health breaks completeness down by zone and artifact", async () => {
    const r = await call(health.GET, { token: cra.token, params: { studyId: study.id } });
    expect(r.status).toBe(200);
    const z = r.body.taxonomy.find((x: { zone: string }) => x.zone === zone);
    expect(z).toBeTruthy();
    expect(z.label).not.toMatch(/^Zone /);
    const a = z.artifacts.find((x: { artifact_num: string }) => x.artifact_num === artifact);
    expect(a.final).toBeGreaterThanOrEqual(4);
    expect(a.total).toBeGreaterThanOrEqual(a.final);
  });

  it("daily snapshots keep each country's and site's figures and the trend returns them", async () => {
    const { data: s } = await admin().from("studies").select("id, org_id, study_id").eq("id", study.id).single();
    const scopes = snapshotScopes(await studyHealth(admin(), s!));
    expect(Object.keys(scopes).sort()).toEqual([de, s1].sort());
    expect(scopes[s1]).toMatchObject({ level: "site", completeness: 100 });
    const { error } = await admin().from("health_snapshots").upsert([{ org_id: org, study_id: study.id, taken_on: "2026-01-02", indicators: {}, scopes }], { onConflict: "study_id,taken_on" });
    expect(error).toBeNull();
    const r = await call(health.GET, { token: cra.token, params: { studyId: study.id } });
    const snap = r.body.trend.find((t: { taken_on: string }) => t.taken_on === "2026-01-02");
    expect(snap.scopes[s1].completeness).toBe(100);
  });
});

describe("signature matrix (SIG-04)", () => {
  it("lists every signed or attested action with its meaning; only a migration can change it", async () => {
    const r = await call(qcConfig.GET, { token: cra.token });
    expect(r.body.signature_matrix).toHaveLength(12);
    expect(r.body.signature_matrix).toContainEqual(expect.objectContaining({ action: "oversight_review", control: "signature", meaning: "Oversight review completed" }));
    expect(r.body.signature_matrix).toContainEqual(expect.objectContaining({ action: "qc_decision", control: "configurable" }));
    const { error } = await lead.db.from("signature_matrix").update({ meaning: "Changed" }).eq("action", "oversight_review");
    const { data } = await admin().from("signature_matrix").select("meaning").eq("action", "oversight_review").single();
    expect(error !== null || data!.meaning === "Oversight review completed").toBe(true);
    expect(data!.meaning).toBe("Oversight review completed");
    // The meaning recorded by the signature matches the matrix.
    const { data: sig } = await admin().from("signature_events").select("meaning").eq("org_id", org).eq("action", "oversight_review").single();
    expect(sig!.meaning).toBe("Oversight review completed");
  });
});
