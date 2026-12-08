// Part 26: duplicate warnings for hidden records (AZB-09), task assignment scope (AZB-11), certification cleared by a new
// file (CCP-06), the Collaboration step (WFL-02), organisation document types (RM-07) and the ingestion API (MIG-10).
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as intake from "@/app/api/v1/studies/[studyId]/intake/route";
import * as intakeItem from "@/app/api/v1/studies/[studyId]/intake/[itemId]/route";
import * as fileItem from "@/app/api/v1/studies/[studyId]/intake/[itemId]/file/route";
import * as filePlan from "@/app/api/v1/qc-config/file-plan/route";
import * as submit from "@/app/api/v1/documents/[documentId]/submit/route";
import * as complete from "@/app/api/v1/tasks/[taskId]/complete/route";
import * as collaborate from "@/app/api/v1/tasks/[taskId]/collaborate/route";
import * as reassign from "@/app/api/v1/tasks/[taskId]/reassign/route";
import * as task from "@/app/api/v1/tasks/[taskId]/route";
import * as orgTypes from "@/app/api/v1/org-document-types/route";
import * as orgType from "@/app/api/v1/org-document-types/[typeId]/route";
import * as apiKeys from "@/app/api/v1/api-keys/route";
import * as revokeKey from "@/app/api/v1/api-keys/[keyId]/revoke/route";
import * as ingestUploads from "@/app/api/v1/ingest/uploads/route";
import * as ingestDocs from "@/app/api/v1/ingest/documents/route";
import * as ingestDoc from "@/app/api/v1/ingest/documents/[itemId]/route";
import { Fixtures, admin, anonClient, apiRequest, call, type TestUser } from "./fixtures";

const fx = new Fixtures();
let org: string;
let sysadmin: TestUser, lead: TestUser, cra: TestUser, siteCra: TestUser, qa: TestUser;
let study: { id: string; code: string };
let de: string, s1: string, s2: string;
let artifact: string, artifactName: string;
const paths: string[] = [];
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const pdf = (label: string) => new TextEncoder().encode(`%PDF-1.4\n% part26 ${label} ${fx.runId}\n`);

async function seedDoc(title: string, bytes: Uint8Array, scope: { country?: string; site?: string } = {}, fields: Record<string, unknown> = {}) {
  const hash = sha(bytes);
  const path = `${org}/${study.code}/${hash}.pdf`;
  await admin().storage.from("Documents").upload(path, bytes, { upsert: true });
  paths.push(path);
  const { data, error } = await admin().from("documents").insert([{ org_id: org, user_id: lead.id, study_id: study.code, artifact_num: artifact, artifact_name: artifactName,
    status: "Draft", custom_file_name: title, file_path: path, file_name: `${title}.pdf`, file_type: "application/pdf", file_hash: hash,
    study_country_id: scope.country ?? null, study_site_id: scope.site ?? null, ...fields }]).select("id").single();
  if (error) throw error;
  return data.id as string;
}
async function receive(u: TestUser, label: string, bytes = pdf(label)) {
  const hash = sha(bytes);
  const path = `${org}/${study.code}/${hash}.pdf`;
  await u.db.storage.from("Documents").upload(path, bytes);
  paths.push(path);
  const r = await call(intake.POST, { token: u.token, method: "POST", params: { studyId: study.id }, body: { file_path: path, file_name: `${label}.pdf`, file_type: "application/pdf", file_size_bytes: bytes.length, file_hash: hash } });
  if (r.status !== 201) throw new Error(JSON.stringify(r.body));
  return r.body;
}

beforeAll(async () => {
  org = await fx.org("p26");
  sysadmin = await fx.user("p26-admin", { orgId: org, role: "System Administrator" });
  lead = await fx.user("p26-lead", { orgId: org, role: "TMF Lead" });
  cra = await fx.user("p26-cra", { orgId: org, role: "CRA" });
  siteCra = await fx.user("p26-sitecra", { orgId: org, role: "CRA" });
  qa = await fx.user("p26-qa", { orgId: org, role: "Quality Assurance" });
  study = await fx.study(org, "P26");
  for (const u of [cra, siteCra, qa]) await fx.member(org, study.code, u, u === qa ? "Quality Assurance" : "CRA");
  const a = admin();
  const { error } = await lead.db.rpc("seed_study_tmf_config", { p_study_code: study.code });
  if (error) throw error;
  const art = (await a.from("tmf_config").select("artifact_num, artifact_name").eq("study_id", study.code).eq("type", "artifact").eq("is_enabled", true).order("artifact_num").limit(1).single()).data!;
  artifact = art.artifact_num; artifactName = art.artifact_name;
  const party = (await a.from("parties").insert([{ org_id: org, party_type: "site", name: `Site ${fx.runId}` }]).select("id").single()).data!.id;
  de = (await a.from("study_countries").insert([{ org_id: org, study_id: study.id, country_code: "DE" }]).select("id").single()).data!.id;
  for (const [n, set] of [["101", (v: string) => (s1 = v)], ["102", (v: string) => (s2 = v)]] as const) {
    set((await a.from("study_sites").insert([{ org_id: org, study_id: study.id, study_country_id: de, site_number: n, site_party_id: party, display_name: `Site ${n}`, status: "ongoing" }]).select("id").single()).data!.id);
  }
  await a.from("study_members").update({ site_ids: [s1] }).eq("study_id", study.code).eq("user_id", siteCra.id);
});

afterAll(async () => {
  const a = admin();
  await a.from("intake_items").delete().eq("org_id", org);
  await a.from("document_tasks").delete().eq("org_id", org);
  await a.from("document_file_versions").delete().eq("org_id", org);
  await a.from("documents").delete().eq("org_id", org);
  await a.from("org_document_types").delete().eq("org_id", org);
  await a.from("api_keys").delete().eq("org_id", org);
  await a.from("file_plan_steps").delete().eq("org_id", org);
  await a.from("artifact_field_rules").delete().eq("org_id", org);
  if (paths.length) await a.storage.from("Documents").remove(paths);
  await fx.cleanup();
});

describe("duplicate warnings never identify a hidden record (AZB-09)", () => {
  it("a same-file match the uploader cannot see only says the file cannot be accepted", async () => {
    const bytes = pdf("hidden-site-102");
    await seedDoc("Secret site 102 log", bytes, { country: de, site: s2 });
    const item = await receive(siteCra, "my copy", bytes);
    expect(item).toMatchObject({ duplicate_status: "blocked", duplicate_of: null, duplicate_reason: "This file cannot be accepted: the same file is already in the TMF" });
    expect(JSON.stringify(item)).not.toContain("Secret site 102 log");
  });

  it("a same-name match the uploader cannot see is not reported; a visible one still names the record", async () => {
    await seedDoc("namesake", pdf("namesake-102"), { country: de, site: s2 });
    const hidden = await receive(siteCra, "namesake", pdf("namesake-other"));
    expect(hidden).toMatchObject({ duplicate_status: "none", duplicate_reason: null });
    const visible = await receive(cra, "namesake", pdf("namesake-third"));
    expect(visible.duplicate_status).toBe("warning");
    expect(visible.duplicate_reason).toMatch(/namesake/);
  });
});

describe("task assignment respects the assignee's scope (AZB-11)", () => {
  let taskId: string;
  it("a site-102 QC task can't be given to someone limited to site 101, nor seen by them", async () => {
    const doc = await seedDoc("Site 102 report", pdf("site-102-report"), { country: de, site: s2 });
    const sub = await call(submit.POST, { token: lead.token, method: "POST", params: { documentId: doc }, body: {} });
    expect(sub.status).toBe(200);
    taskId = sub.body.task_id ?? (await admin().from("document_tasks").select("id").eq("document_id", doc).single()).data!.id;
    const bad = await call(reassign.POST, { token: lead.token, method: "POST", params: { taskId }, body: { user_id: siteCra.id, reason: "Cover for the CRA" } });
    expect(bad.status).toBe(400);
    expect(bad.body.error.message).toMatch(/cannot (see this document|approve)/);
    const ok = await call(reassign.POST, { token: lead.token, method: "POST", params: { taskId }, body: { user_id: qa.id, reason: "QA reviews this one" } });
    expect(ok.status).toBe(200);
    expect((await siteCra.db.from("document_tasks").select("id").eq("id", taskId)).data).toEqual([]);
    expect((await call(task.GET, { token: siteCra.token, params: { taskId } })).status).toBe(404);
  });
});

describe("a new file clears the certification (CCP-06)", () => {
  it("the certified mark is removed and audited when the file changes", async () => {
    const doc = await seedDoc("Certified letter", pdf("certified-v1"), {}, { certified_copy: true });
    const v2 = pdf("certified-v2");
    const p2 = `${org}/${study.code}/${sha(v2)}.pdf`;
    await admin().storage.from("Documents").upload(p2, v2);
    paths.push(p2);
    const { error } = await admin().from("documents").update({ file_path: p2, file_hash: sha(v2), file_name: "letter-v2.pdf" }).eq("id", doc);
    expect(error).toBeNull();
    const { data } = await admin().from("documents").select("certified_copy").eq("id", doc).single();
    expect(data!.certified_copy).toBe(false);
    const { data: audit } = await admin().from("audit_trail").select("action, new_value").eq("document_id", doc).eq("action", "Certification cleared");
    expect(audit).toHaveLength(1);
  });
});

describe("Collaboration step (WFL-02)", () => {
  it("collaboration steps come first and a plan needs a QC step", async () => {
    const late = await call(filePlan.PUT, { token: qa.token, method: "PUT", body: { artifact_num: artifact, steps: [{ step_type: "inbound_qc", duration_days: 5 }, { step_type: "collaboration", duration_days: 5 }], reason: "Wrong order" } });
    expect(late.status).toBe(400);
    const noQc = await call(filePlan.PUT, { token: qa.token, method: "PUT", body: { artifact_num: artifact, steps: [{ step_type: "collaboration", duration_days: 5 }], reason: "No QC" } });
    expect(noQc.status).toBe(400);
    const ok = await call(filePlan.PUT, { token: qa.token, method: "PUT", body: { artifact_num: artifact,
      steps: [{ step_type: "collaboration", assignee_role: "CRA", duration_days: 3 }, { step_type: "inbound_qc", duration_days: 5 }], reason: "Site input before QC" } });
    expect(ok.status).toBe(200);
  });

  it("the CRA completes collaboration without a signature; then Inbound QC opens", async () => {
    const doc = await seedDoc("Collaborative plan", pdf("collab"));
    const sub = await call(submit.POST, { token: lead.token, method: "POST", params: { documentId: doc }, body: {} });
    expect(sub.status).toBe(200);
    const { data: t1 } = await admin().from("document_tasks").select("id, task_type, assignee_role").eq("document_id", doc).eq("status", "open").single();
    expect(t1).toMatchObject({ task_type: "collaboration", assignee_role: "CRA" });
    const screen = await call(task.GET, { token: cra.token, params: { taskId: t1!.id } });
    expect(screen.body).toMatchObject({ task: { kind: "collaboration", step: "Collaboration" }, can_work: true });
    const decide = await call(complete.POST, { token: qa.token, method: "POST", params: { taskId: t1!.id }, body: { outcome: "accept", password: qa.password } });
    expect(decide.status).toBeGreaterThanOrEqual(400);
    expect((await call(collaborate.POST, { token: cra.token, method: "POST", params: { taskId: t1!.id }, body: { comment: "" } })).status).toBe(400);
    const done = await call(collaborate.POST, { token: cra.token, method: "POST", params: { taskId: t1!.id }, body: { comment: "Site signature page added" } });
    expect(done.status).toBe(200);
    const { data: t2 } = await admin().from("document_tasks").select("task_type").eq("document_id", doc).eq("status", "open").single();
    expect(t2!.task_type).toBe("inbound_qc");
    const { data: sigs } = await admin().from("signature_events").select("id").eq("document_id", doc);
    expect(sigs).toEqual([]);
    const history = (await call(task.GET, { token: qa.token, params: { taskId: t1!.id } })).body.history;
    expect(history[0]).toMatchObject({ step: "Collaboration", status: "completed", decision: { outcome: "done", comment: "Site signature page added" } });
    const { data: audit } = await admin().from("audit_trail").select("action").eq("document_id", doc).eq("action", "Collaboration completed");
    expect(audit).toHaveLength(1);
  });
});

describe("organisation document types (RM-07)", () => {
  let typeId: string, rowVersion: number;
  it("administrators and TMF leads add them with a reason; the record type can't change", async () => {
    const body = { name: "Monitoring Visit Report – Interim", artifact_num: artifact, change_reason: "Our naming" };
    expect((await call(orgTypes.POST, { token: cra.token, method: "POST", body })).status).toBe(403);
    const r = await call(orgTypes.POST, { token: lead.token, method: "POST", body });
    expect(r.status).toBe(201);
    typeId = r.body.id; rowVersion = r.body.row_version;
    expect((await call(orgTypes.POST, { token: lead.token, method: "POST", body })).status).toBe(409);
    const { error } = await lead.db.from("org_document_types").update({ artifact_num: "99.99.99" }).eq("id", typeId);
    expect(error?.message).toMatch(/cannot be changed/);
    expect((await call(orgTypes.GET, { token: cra.token })).body.data.map((t: { name: string }) => t.name)).toContain(body.name);
  });

  it("choosing one in intake sets its record type and is filed onto the document", async () => {
    const item = await receive(cra, "interim mvr");
    const set = await call(intakeItem.PATCH, { token: cra.token, method: "PATCH", params: { studyId: study.id, itemId: item.id }, body: { row_version: item.row_version, org_document_type_id: typeId } });
    expect(set.status).toBe(200);
    expect(set.body).toMatchObject({ org_document_type_id: typeId, artifact_num: artifact });
    const filed = await call(fileItem.POST, { token: cra.token, method: "POST", params: { studyId: study.id, itemId: item.id } });
    expect(filed.status).toBe(201);
    const { data: doc } = await admin().from("documents").select("org_document_type_id, artifact_num").eq("id", filed.body.document_id).single();
    expect(doc).toMatchObject({ org_document_type_id: typeId, artifact_num: artifact });
  });

  it("a retired type can't be chosen", async () => {
    const r = await call(orgType.PATCH, { token: lead.token, method: "PATCH", params: { typeId }, body: { status: "retired", row_version: rowVersion, change_reason: "Renamed" } });
    expect(r.status).toBe(200);
    const item = await receive(cra, "late interim");
    const set = await call(intakeItem.PATCH, { token: cra.token, method: "PATCH", params: { studyId: study.id, itemId: item.id }, body: { row_version: item.row_version, org_document_type_id: typeId } });
    expect(set.status).toBe(400);
    expect(set.body.error.message).toMatch(/retired/);
  });
});

describe("ingestion API (MIG-10)", () => {
  let key: string, keyId: string, itemId: string;
  const ingest = (handler: typeof ingestUploads.POST, body: unknown, apiKey = key) =>
    handler(new Request("http://localhost/api/v1/ingest", { method: "POST", headers: { "Content-Type": "application/json", "X-API-Key": apiKey }, body: JSON.stringify(body) }))
      .then(async (r) => ({ status: r.status, body: await r.json() }));

  it("only administrators create keys; the key is shown once and its hash never leaves the server", async () => {
    expect((await call(apiKeys.POST, { token: lead.token, method: "POST", body: { name: "CTMS", reason: "Integration" } })).status).toBe(403);
    const r = await call(apiKeys.POST, { token: sysadmin.token, method: "POST", body: { name: "CTMS", reason: "Integration with the CTMS" } });
    expect(r.status).toBe(201);
    key = r.body.key; keyId = r.body.id;
    expect(key).toMatch(/^t360_[A-Za-z0-9]{40}$/);
    const list = await call(apiKeys.GET, { token: sysadmin.token });
    expect(JSON.stringify(list.body)).not.toContain(key);
    expect(list.body.data[0]).not.toHaveProperty("key_hash");
    expect((await sysadmin.db.from("api_keys").select("key_hash")).error).not.toBeNull();
    const { data: audit } = await admin().from("audit_trail").select("action").eq("org_id", org).eq("action", "api_keys.insert");
    expect(audit).toHaveLength(1);
  });

  it("a document goes through the signed upload into Document Intake, checked and audited", async () => {
    expect((await ingest(ingestUploads.POST, { study_code: study.code, file_name: "x.pdf", file_size_bytes: 10, file_hash: "a".repeat(64) }, "t360_" + "x".repeat(40))).status).toBe(401);
    const bytes = pdf("from-ctms");
    const hash = sha(bytes);
    const up = await ingest(ingestUploads.POST, { study_code: study.code, file_name: "MVR 101.pdf", file_size_bytes: bytes.length, file_hash: hash });
    expect(up.status).toBe(201);
    paths.push(up.body.file_path);
    const { error: upErr } = await anonClient().storage.from("Documents").uploadToSignedUrl(up.body.file_path, up.body.token, bytes, { contentType: "application/pdf" });
    expect(upErr).toBeNull();
    const wrong = await ingest(ingestDocs.POST, { study_code: study.code, file_path: up.body.file_path, file_name: "MVR 101.pdf", file_hash: "b".repeat(64) });
    expect(wrong.status).toBe(400);
    const r = await ingest(ingestDocs.POST, { study_code: study.code, file_path: up.body.file_path, file_name: "MVR 101.pdf", file_type: "application/pdf", file_hash: hash,
      file_size_bytes: bytes.length, source_system: "CTMS", external_id: "MVR-2026-0412", artifact_num: artifact, title: "MVR site 101" });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ status: "received", verification_status: "verified" });
    itemId = r.body.id;
    const { data: item } = await admin().from("intake_items").select("source, api_key_id, external_id, source_system, title, artifact_num").eq("id", itemId).single();
    expect(item).toMatchObject({ source: "api", api_key_id: keyId, external_id: "MVR-2026-0412", source_system: "CTMS", title: "MVR site 101", artifact_num: artifact });
    const { data: audit } = await admin().from("audit_trail").select("user_email, new_value").eq("org_id", org).eq("action", "Document received via API");
    expect(audit).toEqual([expect.objectContaining({ user_email: "api-key:CTMS", new_value: "MVR 101.pdf from CTMS (MVR-2026-0412)" })]);
    // The study team sees it in Document Intake like any upload.
    const list = await call(intake.GET, { token: cra.token, params: { studyId: study.id } });
    expect(list.body.data.map((i: { id: string }) => i.id)).toContain(itemId);
    const again = await ingest(ingestDocs.POST, { study_code: study.code, file_path: up.body.file_path, file_name: "MVR 101.pdf", file_hash: hash });
    expect(again.status).toBe(409);
  });

  it("status follows the item; other studies and revoked keys are refused", async () => {
    const st = await ingestDoc.GET(new Request("http://localhost/x", { headers: { "X-API-Key": key } }), { params: Promise.resolve({ itemId }) });
    expect(await st.json()).toMatchObject({ id: itemId, status: "received", document_id: null });
    await admin().from("studies").update({ is_training: true }).eq("id", study.id);
    const training = await ingest(ingestUploads.POST, { study_code: study.code, file_name: "y.pdf", file_size_bytes: 10, file_hash: "c".repeat(64) });
    await admin().from("studies").update({ is_training: false }).eq("id", study.id);
    expect(training.status).toBe(400);
    expect(training.body.error.message).toMatch(/Training studies/);
    expect((await ingest(ingestUploads.POST, { study_code: "NO-SUCH", file_name: "y.pdf", file_size_bytes: 10, file_hash: "c".repeat(64) })).status).toBe(404);
    expect((await call(revokeKey.POST, { token: sysadmin.token, method: "POST", params: { keyId }, body: { reason: "Integration retired" } })).status).toBe(200);
    expect((await ingest(ingestUploads.POST, { study_code: study.code, file_name: "z.pdf", file_size_bytes: 10, file_hash: "d".repeat(64) })).status).toBe(401);
    expect((await call(revokeKey.POST, { token: sysadmin.token, method: "POST", params: { keyId }, body: { reason: "Again" } })).status).toBe(400);
    void apiRequest;
  });
});
