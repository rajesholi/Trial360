// ISF Phase 6c (docs/isf/phase6c-plan.md): inspector and monitor links. Who can create them, the link + code check and
// lockout, scope (approved only, under review, zones), restricted sections (PI signature), download modes, requests and
// answers, extend and end, and the ISF audit trail entries. Runs on DEV; rows stay behind (ISF tables are no-delete).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { Fixtures, admin, call, type TestUser } from "./fixtures";
import * as indexRoute from "@/app/api/v1/isf/index/route";
import * as uploads from "@/app/api/v1/isf/uploads/route";
import * as records from "@/app/api/v1/isf/records/route";
import * as recordRoute from "@/app/api/v1/isf/records/[recordId]/route";
import * as links from "@/app/api/v1/isf/index/[indexId]/inspections/route";
import * as link from "@/app/api/v1/isf/inspections/[sessionId]/route";
import * as report from "@/app/api/v1/isf/inspections/[sessionId]/report/route";
import * as vSession from "@/app/api/v1/isf/inspect/session/route";
import * as vIndex from "@/app/api/v1/isf/inspect/index/route";
import * as vRecord from "@/app/api/v1/isf/inspect/records/[recordId]/route";
import * as vFile from "@/app/api/v1/isf/inspect/records/[recordId]/file/route";
import * as vRequests from "@/app/api/v1/isf/inspect/requests/route";
import * as vAudit from "@/app/api/v1/isf/inspect/audit/route";

const fx = new Fixtures();
const BUCKET = "isf-documents";
let org: string;
let siteId: string;
let study: { id: string; code: string };
let coordinator: TestUser;
let pi: TestUser;
let staff: TestUser;
let indexId: string;
const itemId: Record<string, string> = {};
const rec: Record<string, string> = {};
const day = 86400000;
const iso = (ms: number) => new Date(Date.now() + ms).toISOString();

type Visitor = { token: string; code: string };
type Handler = (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;

/** Calls a visitor route with the link token and access code headers. */
async function visit(handler: Handler, v: Visitor, body: unknown = {}, params: Record<string, string> = {}) {
  const res = await handler(new Request("http://localhost/api/v1/test", {
    method: "POST", body: JSON.stringify(body),
    headers: { "Content-Type": "application/json", "x-inspection-token": v.token, "x-inspection-code": v.code },
  }), { params: Promise.resolve(params) });
  return { status: res.status, body: res.status === 204 ? null : await res.json() };
}

async function upload(user: TestUser, name: string, bytes: Uint8Array | string, type: string) {
  const staging = `${siteId}/staging/${user.id}/${fx.runId}-${Math.random().toString(36).slice(2)}/${name}`;
  const { error } = await user.db.storage.from(BUCKET).upload(staging, new Blob([bytes as BlobPart], { type }));
  if (error) throw error;
  return (await call(uploads.POST, { token: user.token, method: "POST", body: { site_id: siteId, study_id: study.id, staging_path: staging, file_name: name } })).body.receipt_id as string;
}
async function file(code: string, title: string, opts: { pdf?: boolean } = {}) {
  let receipt: string;
  if (opts.pdf) {
    const doc = await PDFDocument.create();
    doc.addPage([300, 300]);
    receipt = await upload(coordinator, "approval.pdf", await doc.save(), "application/pdf");
  } else {
    receipt = await upload(coordinator, "note.txt", `${title} ${Math.random()}`, "text/plain");
  }
  const res = await call(records.POST, { token: coordinator.token, method: "POST", body: { item_id: itemId[code], receipt_id: receipt, title } });
  if (res.status !== 201) throw new Error(JSON.stringify(res.body));
  return res.body.record_id as string;
}
const review = (user: TestUser, id: string, action: string) =>
  call(recordRoute.POST, { token: user.token, method: "POST", body: { action }, params: { recordId: id } });

const create = (user: TestUser, body: Record<string, unknown>) =>
  call(links.POST, { token: user.token, method: "POST", params: { indexId }, body: {
    visitor_name: "Mona Monitor", visitor_org: "Acme CRO", visitor_type: "Monitor", purpose: "Remote ISF review", ends_at: iso(7 * day), ...body,
  } });
async function newLink(body: Record<string, unknown> = {}, user = coordinator): Promise<Visitor & { id: string }> {
  const res = await create(user, body);
  if (res.status !== 201) throw new Error(JSON.stringify(res.body));
  return { id: res.body.id, token: String(res.body.link).split("#t=")[1], code: res.body.access_code };
}
const visibleIds = async (v: Visitor) => ((await visit(vIndex.POST as Handler, v)).body.records as { id: string }[]).map((r) => r.id);

beforeAll(async () => {
  org = await fx.org("isfins");
  coordinator = await fx.user("isfins-coord", { orgId: org, role: "Site Coordinator" });
  pi = await fx.user("isfins-pi", { orgId: org, role: "Investigator" });
  staff = await fx.user("isfins-cra", { orgId: org, role: "CRA" });
  study = await fx.study(org, "ISFINS");
  await fx.member(org, study.id, pi, "PI");
  await fx.member(org, study.id, staff, "CRA");
  const { data, error } = await admin().from("sites").insert([{ org_id: org, site_name: `test-${fx.runId}`, site_code: "S61" }]).select("id").single();
  if (error) throw error;
  siteId = data.id;
  indexId = (await call(indexRoute.POST, { token: coordinator.token, method: "POST", body: { site_id: siteId, study_id: study.id } })).body.index_id;
  const { data: items } = await admin().from("isf_index_items").select("id, subartifact_code").eq("index_id", indexId)
    .in("subartifact_code", ["ISF_05.02.01-02", "ISF_07.03.01-01", "ISF_07.03.01-02", "ISF_03.02.01-08"]);
  for (const i of items!) itemId[i.subartifact_code] = i.id;

  // A: approved PDF in zone 05. B: draft in zone 07. C: under review in zone 07. D: approved signed consent (restricted).
  rec.A = await file("ISF_05.02.01-02", "Ethics approval", { pdf: true });
  await review(coordinator, rec.A, "submit"); await review(pi, rec.A, "approve");
  rec.B = await file("ISF_07.03.01-01", "IB acknowledgement draft");
  rec.C = await file("ISF_07.03.01-02", "IB acknowledgement under review");
  await review(coordinator, rec.C, "submit");
  rec.D = await file("ISF_03.02.01-08", "Signed ICF 001");
  await review(coordinator, rec.D, "submit"); await review(pi, rec.D, "approve");
}, 180000);
afterAll(async () => {
  const { data } = await admin().from("isf_upload_receipts").select("path").eq("site_id", siteId);
  await admin().storage.from(BUCKET).remove((data ?? []).map((r) => r.path));
  await fx.cleanup();
});

describe("creating a link", () => {
  it("is for the PI and ISF owner only", async () => {
    const res = await create(staff, {});
    expect(res.status).toBe(403);
  });

  it("returns the link and code once and keeps only their hashes", async () => {
    const res = await create(coordinator, {});
    expect(res.status).toBe(201);
    expect(res.body.link).toMatch(/\/site360\/isf\/inspect#t=[\w-]{20,}$/);
    expect(res.body.access_code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    const { data: sec } = await admin().from("isf_inspection_secrets").select("token_hash, code_hash").eq("session_id", res.body.id).single();
    expect(sec!.token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(sec)).not.toContain(String(res.body.link).split("#t=")[1]);
    const { data: s } = await admin().from("isf_inspection_sessions").select("download_mode, include_under_review, created_by").eq("id", res.body.id).single();
    expect(s).toMatchObject({ download_mode: "view_only", include_under_review: false, created_by: coordinator.id });
    const { data: audit } = await admin().from("isf_audit_trail").select("action, actor_id").eq("study_id", study.id).like("action", "ISF inspection link created%");
    expect(audit!.some((a) => a.actor_id === coordinator.id)).toBe(true);
  });

  it("refuses an end in the past or more than 90 days away", async () => {
    expect((await create(coordinator, { ends_at: iso(-day) })).status).toBe(400);
    expect((await create(coordinator, { ends_at: iso(95 * day) })).status).toBe(400);
  });
});

describe("visitor access", () => {
  it("needs the right code; logs logins and wrong codes", async () => {
    const v = await newLink();
    expect((await visit(vSession.POST as Handler, { ...v, code: "AAAA-AAAA" })).status).toBe(401);
    const ok = await visit(vSession.POST as Handler, v);
    expect(ok.status).toBe(200);
    expect(ok.body.study.code).toBe(study.code);
    expect(ok.body.session).not.toHaveProperty("extra_record_ids");
    const { data: act } = await admin().from("isf_inspection_activity").select("kind").eq("session_id", v.id);
    expect(act!.map((a) => a.kind).sort()).toEqual(["failed_code", "login"]);
  });

  it("locks the link after 10 wrong codes; extending unlocks it", async () => {
    const v = await newLink();
    for (let i = 0; i < 10; i++) await visit(vSession.POST as Handler, { ...v, code: "BBBB-BBBB" });
    const locked = await visit(vSession.POST as Handler, v);
    expect(locked.status).toBe(401);
    expect(locked.body.error.message).toMatch(/locked/);
    const ext = await call(link.POST, { token: coordinator.token, method: "POST", params: { sessionId: v.id }, body: { action: "extend", ends_at: iso(10 * day), reason: "Visitor called, unlock" } });
    expect(ext.status).toBe(200);
    expect((await visit(vSession.POST as Handler, v)).status).toBe(200);
  });

  it("shows approved records only by default, and every placeholder", async () => {
    const v = await newLink();
    const res = await visit(vIndex.POST as Handler, v);
    expect(res.status).toBe(200);
    const ids = res.body.records.map((r: { id: string }) => r.id);
    expect(ids).toEqual([rec.A]);
    const codes = res.body.zones.flatMap((z: { sections: { artifacts: { items: { subartifact_code: string }[] }[] }[] }) =>
      z.sections.flatMap((s) => s.artifacts.flatMap((a) => a.items.map((i) => i.subartifact_code))));
    expect(codes).toContain("ISF_03.02.01-08");   // restricted placeholder still listed
    expect(res.body.restricted_sections).toContain("ISF_03.02");
    expect(res.body.records[0]).not.toHaveProperty("file_path");
  });

  it("includes records under review when ticked, never drafts", async () => {
    const v = await newLink({ include_under_review: true });
    expect((await visibleIds(v)).sort()).toEqual([rec.A, rec.C].sort());
  });

  it("limits records and placeholders to the chosen zones", async () => {
    const v = await newLink({ scope_codes: ["ISF_07"], include_under_review: true });
    const res = await visit(vIndex.POST as Handler, v);
    expect(res.body.records.map((r: { id: string }) => r.id)).toEqual([rec.C]);
    expect(res.body.zones.map((z: { code: string }) => z.code)).toEqual(["ISF_07"]);
    expect((await visit(vRecord.POST as Handler, v, {}, { recordId: rec.A })).status).toBe(404);
  });
});

describe("restricted sections", () => {
  it("hides signed consent records unless the PI includes them with a signature", async () => {
    const v = await newLink();
    expect((await visit(vRecord.POST as Handler, v, {}, { recordId: rec.D })).status).toBe(404);
    expect((await create(coordinator, { include_restricted: ["ISF_03.02"], restricted_reason: "Inspector needs consent forms", password: coordinator.password })).status).toBe(403);
    expect((await create(pi, { include_restricted: ["ISF_03.02"], restricted_reason: "Inspector needs consent forms" })).status).toBe(400);
    expect((await create(pi, { include_restricted: ["ISF_03.02"], restricted_reason: "Inspector needs consent forms", password: "wrong-password" })).status).toBe(400);
    const res = await create(pi, { visitor_type: "Regulatory inspector", include_restricted: ["ISF_03.02"], restricted_reason: "FDA inspection: consent review", password: pi.password });
    expect(res.status).toBe(201);
    const pv = { token: String(res.body.link).split("#t=")[1], code: res.body.access_code };
    expect((await visibleIds(pv)).sort()).toEqual([rec.A, rec.D].sort());
    const { data: s } = await admin().from("isf_inspection_sessions").select("restricted_signature_id").eq("id", res.body.id).single();
    const { data: sig } = await admin().from("isf_signature_events").select("signer_id, meaning").eq("id", s!.restricted_signature_id).single();
    expect(sig).toMatchObject({ signer_id: pi.id });
    expect(sig!.meaning).toMatch(/Released restricted sections/);
  });
});

describe("files", () => {
  it("lets the visitor view; view-only links refuse downloads", async () => {
    const v = await newLink();
    const view = await visit(vFile.POST as Handler, v, { purpose: "view" }, { recordId: rec.A });
    expect(view.status).toBe(200);
    expect(view.body.url).toMatch(/^https?:\/\//);
    expect((await visit(vFile.POST as Handler, v, { purpose: "download" }, { recordId: rec.A })).status).toBe(403);
  });

  it("watermarked links serve a stamped PDF and log the download in the ISF audit trail", async () => {
    const v = await newLink({ download_mode: "watermark" });
    const res = await visit(vFile.POST as Handler, v, { purpose: "download" }, { recordId: rec.A });
    expect(res.status).toBe(200);
    expect(res.body.watermarked).toBe(true);
    const { data: a } = await admin().from("isf_audit_trail").select("actor_id, actor_email, document_id")
      .eq("study_id", study.id).eq("action", "ISF record downloaded through an inspection link");
    expect(a!.some((x) => x.document_id === rec.A && x.actor_id === null && /^Visitor: Mona Monitor/.test(x.actor_email ?? ""))).toBe(true);
  });

  it("original links serve the stored file", async () => {
    const v = await newLink({ download_mode: "original", include_under_review: true });
    const res = await visit(vFile.POST as Handler, v, { purpose: "download" }, { recordId: rec.C });
    expect(res.status).toBe(200);
    expect(res.body.watermarked).toBe(false);
  });
});

describe("requests and answers", () => {
  it("the visitor asks, the site answers with a record and adds it to the link", async () => {
    const v = await newLink();
    const asked = await visit(vRequests.POST as Handler, v, { action: "create", kind: "document", subject: "IB acknowledgement please" });
    expect(asked.status).toBe(201);
    const site = await call(link.GET as never, { token: coordinator.token, params: { sessionId: v.id } });
    expect(site.body.requests[0]).toMatchObject({ status: "open", subject: "IB acknowledgement please" });
    // Staff can read but not answer.
    expect((await call(link.POST, { token: staff.token, method: "POST", params: { sessionId: v.id }, body: { action: "answer", request_id: asked.body.id, response: "Here" } })).status).toBe(403);
    const ans = await call(link.POST, { token: coordinator.token, method: "POST", params: { sessionId: v.id }, body: { action: "answer", request_id: asked.body.id, response: "Draft attached", record_id: rec.B, add_to_link: true } });
    expect(ans.status).toBe(200);
    expect((await visibleIds(v)).sort()).toEqual([rec.A, rec.B].sort());
    const mine = await visit(vRequests.POST as Handler, v, { action: "list" });
    expect(mine.body.data[0]).toMatchObject({ status: "answered", response: "Draft attached", response_record_id: rec.B });
  });

  it("adding a restricted record to a link without that section does not reveal it", async () => {
    const v = await newLink();
    const asked = await visit(vRequests.POST as Handler, v, { action: "create", kind: "document", subject: "Consent for 001" });
    await call(link.POST, { token: coordinator.token, method: "POST", params: { sessionId: v.id }, body: { action: "answer", request_id: asked.body.id, response: "Attached", record_id: rec.D, add_to_link: true } });
    expect(await visibleIds(v)).not.toContain(rec.D);
    expect((await visit(vRequests.POST as Handler, v, { action: "list" })).body.data[0].response_record_id).toBeNull();
  });
});

describe("ending, audit trail access and the activity report", () => {
  it("ending needs a reason and shuts the link", async () => {
    const v = await newLink();
    expect((await call(link.POST, { token: coordinator.token, method: "POST", params: { sessionId: v.id }, body: { action: "end", reason: "" } })).status).toBe(400);
    expect((await call(link.POST, { token: coordinator.token, method: "POST", params: { sessionId: v.id }, body: { action: "end", reason: "Review finished" } })).status).toBe(200);
    const after = await visit(vSession.POST as Handler, v);
    expect(after.status).toBe(401);
    expect(after.body.error.message).toMatch(/ended/);
    const { data: a } = await admin().from("isf_audit_trail").select("signature_reason").eq("study_id", study.id).like("action", "ISF inspection link ended%");
    expect(a!.map((x) => x.signature_reason)).toContain("Review finished");
  });

  it("the ISF audit trail is only shown when the link includes it", async () => {
    expect((await visit(vAudit.POST as Handler, await newLink())).status).toBe(403);
    const v = await newLink({ include_audit: true });
    const res = await visit(vAudit.POST as Handler, v);
    expect(res.status).toBe(200);
    // Entries about the restricted consent record are not shown.
    expect(res.body.data.every((e: { record_id: string | null }) => e.record_id !== rec.D)).toBe(true);
    expect(res.body.data.length).toBeGreaterThan(0);
  });

  it("the site downloads the activity report, and that is audited", async () => {
    const v = await newLink();
    await visit(vSession.POST as Handler, v);
    const res = await (report.GET as unknown as Handler)(new Request("http://localhost/api/v1/test", { headers: { Authorization: `Bearer ${coordinator.token}` } }), { params: Promise.resolve({ sessionId: v.id }) });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/spreadsheetml/);
    const { count } = await admin().from("isf_audit_trail").select("id", { count: "exact", head: true }).eq("study_id", study.id).eq("action", "ISF inspection activity report exported");
    expect(count).toBeGreaterThan(0);
  });
});
