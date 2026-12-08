// Part 63b (manual, no AI): requests for missing documents. Sending, permissions, validation, locked requests,
// automatic fulfilment when the expected record is fulfilled, cancel with a reason, audit, no deletes.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, call, type TestUser } from "./fixtures";
import * as requests from "@/app/api/v1/studies/[studyId]/document-requests/route";
import * as cancel from "@/app/api/v1/document-requests/[requestId]/cancel/route";

const fx = new Fixtures();
let org: string, otherOrg: string;
let lead: TestUser, cra: TestUser;
let study: { id: string; code: string }, other: { id: string; code: string };
let ph1: string, ph2: string, phDone: string, phOther: string, person: string, noEmail: string, outsider: string;

async function placeholder(studyId: string, orgId: string, title: string, status = "open") {
  const { data, error } = await admin().from("placeholders").insert([{ org_id: orgId, study_id: studyId, artifact_num: "05.02.04", artifact_name: "Principal Investigator Curriculum Vitae", level: "study", title, due_date: "2026-06-01" }]).select("id").single();
  if (error) throw error;
  if (status !== "open") {
    const { error: e } = await admin().from("placeholders").update({ status, cancel_reason: "Not needed for this study", change_reason: "test" }).eq("id", data.id);
    if (e) throw e;
  }
  return data.id as string;
}

beforeAll(async () => {
  org = await fx.org("p63b");
  otherOrg = await fx.org("p63b-other");
  lead = await fx.user("p63b-lead", { orgId: org, role: "TMF Lead" });
  cra = await fx.user("p63b-cra", { orgId: org, role: "CRA" });
  study = await fx.study(org, "p63b");
  other = await fx.study(org, "p63b-2");
  await fx.member(org, study.code, cra, "CRA");
  for (const s of [study, other]) { const { error } = await lead.db.rpc("seed_study_tmf_config", { p_study_code: s.code }); if (error) throw error; }
  ph1 = await placeholder(study.id, org, "PI CV site 102");
  ph2 = await placeholder(study.id, org, "PI CV site 201");
  phDone = await placeholder(study.id, org, "Already in", "cancelled");
  phOther = await placeholder(other.id, org, "Other study CV");
  const ins = async (orgId: string, email: string | null) => (await admin().from("persons").insert([{ org_id: orgId, given_name: "Sam", family_name: "Site", email }]).select("id").single()).data!.id as string;
  person = await ins(org, `site-${fx.runId}@example.test`);
  noEmail = await ins(org, null);
  outsider = await ins(otherOrg, `other-${fx.runId}@example.test`);
}, 180_000);

afterAll(async () => {
  const a = admin();
  const { data: reqs } = await a.from("document_requests").select("id").eq("org_id", org);
  const ids = (reqs ?? []).map((r) => r.id);
  if (ids.length) { await a.from("document_request_items").delete().in("request_id", ids); await a.from("document_requests").delete().in("id", ids); }
  await a.from("placeholders").delete().eq("org_id", org);
  await a.from("persons").delete().in("org_id", [org, otherOrg]);
  await fx.cleanup();
}, 180_000);

const P = () => ({ studyId: study.id });
let requestId: string;

describe("document requests (Part 63b)", () => {
  it("refuses anonymous callers and users without edit_study", async () => {
    expect((await call(requests.POST, { method: "POST", params: P(), body: { placeholder_ids: [ph1], person_id: person } })).status).toBe(401);
    expect((await call(requests.POST, { token: cra.token, method: "POST", params: P(), body: { placeholder_ids: [ph1], person_id: person } })).status).toBe(403);
  });

  it("validates the records and the recipient", async () => {
    const send = (body: unknown) => call(requests.POST, { token: lead.token, method: "POST", params: P(), body });
    expect((await send({ placeholder_ids: [ph1, phOther], person_id: person })).status).toBe(404); // other study
    expect((await send({ placeholder_ids: [phDone], person_id: person })).status).toBe(400); // not open
    expect((await send({ placeholder_ids: [ph1], person_id: outsider })).status).toBe(404); // other organisation
    expect((await send({ placeholder_ids: [ph1], person_id: noEmail })).status).toBe(400); // no email
    expect((await send({ placeholder_ids: [], person_id: person })).status).toBe(400);
  });

  it("sends a request with one item per record; the database stamps sender and time", async () => {
    const r = await call(requests.POST, { token: lead.token, method: "POST", params: P(), body: { placeholder_ids: [ph1, ph2, ph1], person_id: person, message: "Please send these this week." } });
    expect(r.status).toBe(201);
    requestId = r.body.request.id;
    expect(r.body.request).toMatchObject({ status: "open", recipient_email: `site-${fx.runId}@example.test`, recipient_name: "Sam Site", sent_by_email: lead.email });
    expect(r.body.request.email_status).toBe("failed"); // tests never send real email (no RESEND_API_KEY)
    expect(r.body.request.document_request_items).toHaveLength(2);
    expect(Math.abs(Date.parse(r.body.request.created_at) - Date.now())).toBeLessThan(120_000);
    const list = await call(requests.GET, { token: cra.token, params: P() });
    expect(list.body.data.map((x: { id: string }) => x.id)).toContain(requestId);
  });

  it("a sent request cannot be edited or deleted, and items can't be written by users", async () => {
    const upd = await lead.db.from("document_requests").update({ message: "changed", recipient_email: "x@evil.test" }).eq("id", requestId);
    expect(upd.error).not.toBeNull();
    await lead.db.from("document_requests").delete().eq("id", requestId);
    expect((await admin().from("document_requests").select("id").eq("id", requestId)).data).toHaveLength(1);
    const item = await lead.db.from("document_request_items").update({ status: "fulfilled" }).eq("request_id", requestId);
    expect(item.error).not.toBeNull();
  });

  it("fulfils items and then the request when the expected records are fulfilled", async () => {
    const fulfil = async (ph: string) => {
      const { data: doc, error } = await admin().from("documents").insert([{ org_id: org, user_id: lead.id, study_id: study.code, artifact_num: "05.02.04", artifact_name: "CV", status: "Approved", approved_at: new Date().toISOString(), approved_by: "x@example.test" }]).select("id").single();
      if (error) throw error;
      const { error: e } = await admin().from("placeholders").update({ status: "fulfilled", document_id: doc.id, change_reason: "linked" }).eq("id", ph);
      if (e) throw e;
      return doc.id as string;
    };
    const d1 = await fulfil(ph1);
    const first = await admin().from("document_requests").select("status, document_request_items(placeholder_id, status, fulfilled_document_id)").eq("id", requestId).single();
    expect(first.data!.status).toBe("open");
    expect(first.data!.document_request_items.find((i: { placeholder_id: string }) => i.placeholder_id === ph1)).toMatchObject({ status: "fulfilled", fulfilled_document_id: d1 });
    await fulfil(ph2);
    const after = await admin().from("document_requests").select("status, fulfilled_at").eq("id", requestId).single();
    expect(after.data!.status).toBe("fulfilled");
    expect(after.data!.fulfilled_at).not.toBeNull();
  });

  it("cancels an open request only with a reason; items close too; audited", async () => {
    const ph3 = await placeholder(study.id, org, "IRB site 102");
    const r = await call(requests.POST, { token: lead.token, method: "POST", params: P(), body: { placeholder_ids: [ph3], person_id: person } });
    const id = r.body.request.id;
    expect((await call(cancel.POST, { token: lead.token, method: "POST", params: { requestId: id }, body: {} })).status).toBe(400);
    expect((await call(cancel.POST, { token: cra.token, method: "POST", params: { requestId: id }, body: { reason: "Not needed" } })).status).toBe(403);
    expect((await call(cancel.POST, { token: lead.token, method: "POST", params: { requestId: id }, body: { reason: "Sent to the wrong person" } })).status).toBe(200);
    const { data } = await admin().from("document_requests").select("status, cancelled_by, cancelled_at, change_reason, document_request_items(status)").eq("id", id).single();
    expect(data).toMatchObject({ status: "cancelled", cancelled_by: lead.id, change_reason: "Sent to the wrong person", document_request_items: [{ status: "cancelled" }] });
    expect((await call(cancel.POST, { token: lead.token, method: "POST", params: { requestId: id }, body: { reason: "again" } })).status).toBe(404);
    const { data: audit } = await admin().from("audit_trail").select("action").eq("field_changed", `document_requests:${id}`);
    expect((audit ?? []).map((a) => a.action)).toEqual(expect.arrayContaining(["document_requests.insert", "document_requests.update"]));
  });
});
