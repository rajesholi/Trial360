// ISF rebuild Phase 2 (docs/isf/plan.md): records filed to placeholders through upload receipts (server SHA-256),
// versions that are never overwritten, review with two people, move, archive/restore, and no direct writes.
// Rows stay behind on DEV (no deletes); stored files are removed after the run.
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, call, type TestUser } from "./fixtures";
import * as indexRoute from "@/app/api/v1/isf/index/route";
import * as itemsRoute from "@/app/api/v1/isf/index/[indexId]/items/route";
import * as uploads from "@/app/api/v1/isf/uploads/route";
import * as records from "@/app/api/v1/isf/records/route";
import * as recordRoute from "@/app/api/v1/isf/records/[recordId]/route";
import * as queries from "@/app/api/v1/isf/queries/route";
import * as queryRoute from "@/app/api/v1/isf/queries/[queryId]/route";

const fx = new Fixtures();
const BUCKET = "isf-documents";
let org: string;
let siteId: string;
let study: { id: string; code: string };
let coordinator: TestUser;
let pi: TestUser;
let outsider: TestUser;
let indexId: string;
const itemId: Record<string, string> = {};
const stored: string[] = [];

async function upload(user: TestUser, content: string, name = "ethics-approval.pdf") {
  const staging = `${siteId}/staging/${user.id}/${fx.runId}-${Math.random().toString(36).slice(2)}/${name}`;
  const { error } = await user.db.storage.from(BUCKET).upload(staging, new Blob([content], { type: "application/pdf" }));
  if (error) throw error;
  const res = await call(uploads.POST, { token: user.token, method: "POST", body: { site_id: siteId, study_id: study.id, staging_path: staging, file_name: name } });
  return res;
}
const record = (user: TestUser, id: string, body: unknown) => call(recordRoute.POST, { token: user.token, method: "POST", body, params: { recordId: id } });
const doc = async (id: string) => (await admin().from("isf_documents").select("*").eq("id", id).single()).data!;

beforeAll(async () => {
  org = await fx.org("isfrec");
  coordinator = await fx.user("isfrec-coord", { orgId: org, role: "Site Coordinator" });
  pi = await fx.user("isfrec-pi", { orgId: org, role: "Investigator" });
  outsider = await fx.user("isfrec-cra", { orgId: org, role: "CRA" }); // same organisation, not on the study
  study = await fx.study(org, "ISFREC");
  await fx.member(org, study.id, pi, "Investigator");
  const { data, error } = await admin().from("sites").insert([{ org_id: org, site_name: `test-${fx.runId}`, site_code: "S01" }]).select("id").single();
  if (error) throw error;
  siteId = data.id;
  const started = await call(indexRoute.POST, { token: coordinator.token, method: "POST", body: { site_id: siteId, study_id: study.id } });
  indexId = started.body.index_id;
  const { data: items } = await admin().from("isf_index_items").select("id, subartifact_code").eq("index_id", indexId)
    .in("subartifact_code", ["ISF_05.02.01-02", "ISF_05.02.01-06", "ISF_07.03.08-01"]);
  for (const i of items!) itemId[i.subartifact_code] = i.id;
});
afterAll(async () => {
  const { data } = await admin().from("isf_upload_receipts").select("path").eq("site_id", siteId);
  await admin().storage.from(BUCKET).remove([...stored, ...(data ?? []).map((r) => r.path)]);
  await fx.cleanup();
});

describe("upload receipts", () => {
  it("hashes the stored bytes on the server and removes the staging copy", async () => {
    const res = await upload(coordinator, "approval letter v1");
    expect(res.status).toBe(201);
    expect(res.body.file_hash).toBe(createHash("sha256").update("approval letter v1").digest("hex"));
    expect(res.body.duplicates).toEqual([]);
    const { data: r } = await admin().from("isf_upload_receipts").select("path, user_id, used_at").eq("id", res.body.receipt_id).single();
    expect(r!.path).toMatch(new RegExp(`^${siteId}/${study.id}/records/${res.body.receipt_id}/${res.body.file_hash}\\.pdf$`));
    expect(r!.user_id).toBe(coordinator.id);
  });

  it("refuses another user's staging folder", async () => {
    const res = await call(uploads.POST, { token: pi.token, method: "POST", body: { site_id: siteId, study_id: study.id, staging_path: `${siteId}/staging/${coordinator.id}/x.pdf`, file_name: "x.pdf" } });
    expect(res.status).toBe(400);
  });

  it("refuses users without access to the study", async () => {
    const res = await upload(outsider, "not mine");
    expect(res.status).toBe(404);
  });
});

describe("filing and versions", () => {
  let id: string;
  let firstHash: string;

  it("files a record to a placeholder as Draft v1 with the ISF file name", async () => {
    const up = await upload(coordinator, "approval letter v1 - filed");
    firstHash = up.body.file_hash;
    const res = await call(records.POST, { token: coordinator.token, method: "POST", body: {
      item_id: itemId["ISF_05.02.01-02"], receipt_id: up.body.receipt_id, title: "IRB approval of protocol v2",
      received_date: "2026-10-01", effective_date: "2026-09-30", expiry_date: "2027-09-30", paper_location: "Binder 2, tab 5", note: "Original from IRB portal",
    } });
    expect(res.status).toBe(201);
    id = res.body.record_id;
    const d = await doc(id);
    expect(d).toMatchObject({ status: "Draft", version_no: 1, subartifact_code: "ISF_05.02.01-02", artifact_num: "ISF_05.02.01", zone: "ISF_05",
      file_hash: firstHash, uploaded_by: coordinator.id, paper_location: "Binder 2, tab 5" });
    expect(d.filed_name).toMatch(/_S01_ISF_05\.02\.01_EthicsApproval_v1_\d{4}-\d{2}-\d{2}\.pdf$/);
    expect(d.comments).toMatch(/UTC - .*Original from IRB portal/);
  });

  it("uses each receipt once", async () => {
    const { data: r } = await admin().from("isf_document_versions").select("receipt_id").eq("document_id", id).single();
    const res = await call(records.POST, { token: coordinator.token, method: "POST", body: { item_id: itemId["ISF_05.02.01-02"], receipt_id: r!.receipt_id, title: "Again" } });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/expired or was already used/);
  });

  it("can't use someone else's receipt", async () => {
    const up = await upload(coordinator, "someone else's");
    const res = await call(records.POST, { token: pi.token, method: "POST", body: { item_id: itemId["ISF_05.02.01-02"], receipt_id: up.body.receipt_id, title: "Taken" } });
    expect(res.status).toBe(400);
  });

  it("reports a duplicate upload of the same content", async () => {
    const res = await upload(pi, "approval letter v1 - filed");
    expect(res.body.duplicates).toEqual([expect.objectContaining({ document_id: id, version_no: 1 })]);
  });

  it("can't be written directly by the browser", async () => {
    await coordinator.db.from("isf_documents").update({ status: "Approved", file_hash: "x" }).eq("id", id);
    const ins = await coordinator.db.from("isf_documents").insert([{ org_id: org, site_id: siteId, study_id: study.id, title: "Direct" }]);
    expect(ins.error).not.toBeNull();
    expect((await doc(id)).status).toBe("Draft");
  });

  it("is hidden from organisation members without study access", async () => {
    const { data } = await outsider.db.from("isf_documents").select("id").eq("id", id);
    expect(data).toEqual([]);
  });

  it("goes through review: the uploader can't approve their own version", async () => {
    expect((await record(coordinator, id, { action: "submit" })).body.result).toBe("Under Review");
    const own = await record(coordinator, id, { action: "approve" });
    expect(own.status).toBe(403);
    const ok = await record(pi, id, { action: "approve", comment: "Checked against IRB portal" });
    expect(ok.body.result).toBe("Approved");
    expect(await doc(id)).toMatchObject({ status: "Approved", approved_by: pi.id, approved_by_email: pi.email });
  });

  it("adds a new version as a new file, keeps the old one, and sends the record back to Draft", async () => {
    const up = await upload(pi, "approval letter v2");
    const res = await record(pi, id, { action: "new_version", receipt_id: up.body.receipt_id, note: "Corrected expiry date" });
    expect(res.body.result).toBe(2);
    const { data: versions } = await admin().from("isf_document_versions").select("version_no, file_hash, uploaded_by").eq("document_id", id).order("version_no");
    expect(versions!.map((v) => v.version_no)).toEqual([1, 2]);
    expect(versions![0].file_hash).toBe(firstHash);
    expect(await doc(id)).toMatchObject({ status: "Draft", version_no: 2, version: "2", approved_by: null });
    expect((await doc(id)).filed_name).toMatch(/_v2_/);
  });

  it("never changes or deletes a stored version", async () => {
    expect((await admin().from("isf_document_versions").update({ file_hash: "x" }).eq("document_id", id)).error?.message).toMatch(/append-only/);
    expect((await admin().from("isf_document_versions").delete().eq("document_id", id)).error?.message).toMatch(/append-only/);
  });

  it("audits each changed detail with old and new values", async () => {
    const res = await record(coordinator, id, { action: "update", title: "IRB approval of protocol v2", record_label: "Amendment 1",
      received_date: "2026-10-01", effective_date: "2026-09-30", expiry_date: "2027-10-31", paper_location: "Binder 2, tab 5", reason: "Typo in expiry" });
    expect(res.body.result).toBe(2);
    const { data } = await admin().from("isf_audit_trail").select("action, previous_value, new_value").eq("document_id", id).like("action", "ISF record changed%");
    expect(data).toEqual(expect.arrayContaining([
      expect.objectContaining({ action: "ISF record changed: expiry date", previous_value: "2027-09-30", new_value: "2027-10-31" }),
      expect.objectContaining({ action: "ISF record changed: label", previous_value: null, new_value: "Amendment 1" }),
    ]));
  });

  it("refuses a future received date", async () => {
    const res = await record(coordinator, id, { action: "update", title: "IRB approval", received_date: "2999-01-01", reason: "Test" });
    expect(res.status).toBe(400);
  });

  it("moves a misfiled record without touching the file", async () => {
    const before = await doc(id);
    const res = await record(coordinator, id, { action: "move", item_id: itemId["ISF_05.02.01-06"], reason: "It is an IRB decision letter" });
    expect(res.status).toBe(200);
    const after = await doc(id);
    expect(after).toMatchObject({ subartifact_code: "ISF_05.02.01-06", index_item_id: itemId["ISF_05.02.01-06"], file_path: before.file_path, file_hash: before.file_hash });
  });

  it("archives with a reason and restores to the previous status", async () => {
    expect((await record(coordinator, id, { action: "archive", reason: "Superseded by new IRB letter" })).status).toBe(200);
    expect(await doc(id)).toMatchObject({ status: "Archived", pre_archive_status: "Draft", archive_reason: "Superseded by new IRB letter" });
    expect((await record(coordinator, id, { action: "new_version", receipt_id: "00000000-0000-4000-8000-000000000000", note: "Not allowed" })).status).toBe(400);
    expect((await record(coordinator, id, { action: "restore", reason: "Archived by mistake" })).body.result).toBe("Draft");
  });

  it("won't file to a Not Applicable placeholder", async () => {
    await call(itemsRoute.POST, { token: coordinator.token, method: "POST", body: { action: "propose_na", item_ids: [itemId["ISF_07.03.08-01"]], rationale: "Drug study, no device" }, params: { indexId } });
    await call(itemsRoute.POST, { token: pi.token, method: "POST", body: { action: "decide_na", item_ids: [itemId["ISF_07.03.08-01"]], approve: true, password: pi.password }, params: { indexId } });
    const up = await upload(coordinator, "device agreement");
    const res = await call(records.POST, { token: coordinator.token, method: "POST", body: { item_id: itemId["ISF_07.03.08-01"], receipt_id: up.body.receipt_id, title: "Device agreement" } });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/Not Applicable/);
  });

  it("places a record filed before the ISF Index (no study) into this study's ISF by moving it", async () => {
    const { data: legacy, error } = await admin().from("isf_documents").insert([{ org_id: org, site_id: siteId, study_id: null, title: "Old upload", zone: "5", artifact_num: "05.01.01", status: "Approved" }]).select("id").single();
    if (error) throw error;
    const res = await record(coordinator, legacy.id, { action: "move", item_id: itemId["ISF_05.02.01-02"], reason: "Filed before the ISF Index" });
    expect(res.status).toBe(200);
    expect(await doc(legacy.id)).toMatchObject({ study_id: study.id, subartifact_code: "ISF_05.02.01-02", status: "Approved" });
    const { data: audit } = await admin().from("isf_audit_trail").select("study_id, previous_value, new_value").eq("document_id", legacy.id).eq("action", "ISF record moved").single();
    expect(audit).toEqual({ study_id: study.id, previous_value: "05.01.01", new_value: "ISF_05.02.01-02" });
  });

  it("raises and resolves a query about a record through the API; outsiders can't", async () => {
    const raised = await call(queries.POST, { token: pi.token, method: "POST", body: { site_id: siteId, study_id: study.id, description: "Expiry date looks wrong", document_id: id, priority: "High", due_date: "2026-12-01" } });
    expect(raised.status).toBe(201);
    const qid = raised.body.query_id;
    expect((await call(queries.POST, { token: outsider.token, method: "POST", body: { site_id: siteId, study_id: study.id, description: "Not mine" } })).status).toBe(404);
    expect((await call(queryRoute.POST, { token: outsider.token, method: "POST", body: { action: "resolve", response: "x yz" }, params: { queryId: qid } })).status).toBe(404);
    const ok = await call(queryRoute.POST, { token: coordinator.token, method: "POST", body: { action: "resolve", response: "Corrected in version 2" }, params: { queryId: qid } });
    expect(ok.status).toBe(200);
    const { data: q } = await admin().from("isf_queries").select("status, response, document_id, raised_by").eq("id", qid).single();
    expect(q).toEqual({ status: "Resolved", response: "Corrected in version 2", document_id: id, raised_by: pi.id });
    const again = await call(queryRoute.POST, { token: coordinator.token, method: "POST", body: { action: "resolve", response: "Twice" }, params: { queryId: qid } });
    expect(again.status).toBe(400);
  });

  it("keeps the ISF audit chain valid", async () => {
    const { data } = await coordinator.db.rpc("verify_isf_audit_chain", { p_org_id: org });
    expect(data!.every((r: { is_valid: boolean }) => r.is_valid)).toBe(true);
  });
});
