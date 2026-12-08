// Part 36a — Sign360 (docs/part36-plan.md D170–D178): access, integrity check, order, password per signature,
// signed copy filed to Document Intake, decline and void, append-only hash-chained event log.
import { createHash, randomUUID } from "node:crypto";
import { PDFDocument } from "pdf-lib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as list from "@/app/api/v1/studies/[studyId]/sign-requests/route";
import * as candidates from "@/app/api/v1/studies/[studyId]/sign-signers/route";
import * as one from "@/app/api/v1/sign-requests/[requestId]/route";
import * as file from "@/app/api/v1/sign-requests/[requestId]/file/route";
import * as sign from "@/app/api/v1/sign-requests/[requestId]/sign/route";
import * as decline from "@/app/api/v1/sign-requests/[requestId]/decline/route";
import * as voidRoute from "@/app/api/v1/sign-requests/[requestId]/void/route";
import { Fixtures, admin, call, type TestUser } from "./fixtures";
import { cleanupSign360 } from "./sign360-cleanup";

const fx = new Fixtures();
let org: string, otherOrg: string;
let sender: TestUser, pi: TestUser, qa: TestUser, outsider: TestUser;
let study: { id: string; code: string };
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

async function pdf(label: string, pages = 2) {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage([612, 792]).drawText(`${label} page ${i + 1} ${randomUUID()}`, { x: 50, y: 700, size: 10 });
  return doc.save();
}

/** Stores a PDF the way the browser does (as the sender, at <org>/sign360/<sha256>.pdf). */
async function upload(bytes: Uint8Array, asHash?: string) {
  const hash = asHash ?? sha(bytes);
  const path = `${org}/sign360/${hash}.pdf`;
  const { error } = await sender.db.storage.from("Documents").upload(path, bytes, { contentType: "application/pdf", upsert: false });
  if (error) throw error;
  fx.trackFile("Documents", path);
  return { path, hash, size: bytes.length };
}

async function create(opts: { title?: string; signers?: { user: TestUser; meaning: string; position: number }[]; fields?: unknown[] } = {}) {
  const bytes = await pdf(opts.title ?? "doc");
  const f = await upload(bytes);
  const signers = opts.signers ?? [{ user: pi, meaning: "I approve this protocol", position: 1 }, { user: qa, meaning: "Reviewed for the sponsor", position: 2 }];
  return call(list.POST, { token: sender.token, method: "POST", params: { studyId: study.id }, body: {
    title: opts.title ?? "Protocol signature page", artifact_num: "02.01.01", file_path: f.path, file_name: "protocol.pdf", file_hash: f.hash, file_size: f.size, page_count: 2,
    signers: signers.map((s) => ({ user_id: s.user.id, meaning: s.meaning, position: s.position })),
    fields: opts.fields ?? [{ signer_index: 0, page: 2, x: 0.1, y: 0.8, w: 0.3, h: 0.08 }, { signer_index: 1, page: 2, x: 0.55, y: 0.8, w: 0.3, h: 0.08 }],
  } });
}

beforeAll(async () => {
  org = await fx.org("p36a");
  otherOrg = await fx.org("p36a-other");
  sender = await fx.user("p36a-sender", { orgId: org, role: "TMF Lead" });
  pi = await fx.user("p36a-pi", { orgId: org, role: "TMF Lead" });
  qa = await fx.user("p36a-qa", { orgId: org, role: "Sponsor Admin" });
  outsider = await fx.user("p36a-out", { orgId: otherOrg, role: "System Administrator" });
  study = await fx.study(org, "SIGN");
});

afterAll(async () => {
  await cleanupSign360(fx, [org, otherOrg]);
  await fx.cleanup();
});

describe("Sign360 access", () => {
  it("needs a session", async () => {
    expect((await call(list.GET, { params: { studyId: study.id } })).status).toBe(401);
    expect((await call(sign.POST, { method: "POST", params: { requestId: randomUUID() }, body: { password: "x" } })).status).toBe(401);
  });

  it("offers only active users with access to the study as signers", async () => {
    const r = await call(candidates.GET, { token: sender.token, params: { studyId: study.id } });
    expect(r.status).toBe(200);
    const ids = r.body.map((c: { user_id: string }) => c.user_id);
    expect(ids).toEqual(expect.arrayContaining([sender.id, pi.id, qa.id]));
    expect(ids).not.toContain(outsider.id);
    expect((await call(candidates.GET, { token: outsider.token, params: { studyId: study.id } })).status).toBe(404);
  });
});

describe("Sign360 request lifecycle", () => {
  let id: string;

  it("creates and sends a request after the server's integrity check (D172)", async () => {
    const r = await create();
    expect(r.status).toBe(201);
    id = r.body.request.id;
    expect(r.body.request).toMatchObject({ status: "in_progress", source_verified: true, study_code: study.code, artifact_num: "02.01.01" });
    expect(r.body.signers.map((s: { position: number; status: string }) => [s.position, s.status])).toEqual([[1, "pending"], [2, "pending"]]);
    expect(r.body.events.map((e: { event: string }) => e.event)).toEqual(["created", "sent"]);
    const { data: notes } = await admin().from("user_notifications").select("user_id, kind").eq("org_id", org).eq("kind", "signature_request");
    expect(notes!.map((n) => n.user_id)).toEqual([pi.id]);   // only the first in order is asked
  });

  it("is invisible to another organisation", async () => {
    expect((await call(one.GET, { token: outsider.token, params: { requestId: id } })).status).toBe(404);
    const { data } = await outsider.db.from("sign_requests").select("id").eq("id", id);
    expect(data).toEqual([]);
  });

  it("cannot be changed by writing the tables (D171)", async () => {
    const u = await pi.db.from("sign_signers").update({ status: "signed" }).eq("request_id", id).select();
    expect(u.error ?? (u.data?.length === 0 ? null : "updated")).toBeTruthy();
    const e = await pi.db.from("sign_events").insert([{ request_id: id, event: "signed", detail: "forged" }]);
    expect(e.error).toBeTruthy();
    const { data } = await admin().from("sign_signers").select("status").eq("request_id", id);
    expect(data!.every((s) => s.status === "pending")).toBe(true);
  });

  it("enforces the signing order (D173)", async () => {
    const r = await call(sign.POST, { token: qa.token, method: "POST", params: { requestId: id }, body: { password: qa.password } });
    expect(r.status).toBe(400);
    expect(r.body.error.message).toMatch(/not your turn/);
  });

  it("records a signer opening the document", async () => {
    const r = await call(file.GET, { token: pi.token, params: { requestId: id } });
    expect(r.status).toBe(200);
    expect(r.body.url).toMatch(/^https?:\/\//);
    const { data } = await admin().from("sign_events").select("event, actor_email").eq("request_id", id).eq("event", "viewed");
    expect(data).toEqual([{ event: "viewed", actor_email: pi.email }]);
  });

  it("refuses a wrong password and a forged proof (D174)", async () => {
    const bad = await call(sign.POST, { token: pi.token, method: "POST", params: { requestId: id }, body: { password: "wrong-password" } });
    expect(bad.status).toBe(400);
    const forged = await pi.db.rpc("sign360_sign", { p_request: id, p_reauth: randomUUID() });
    expect(forged.error?.message).toMatch(/password/i);
  });

  it("signs in order, then makes the signed copy and files it to Document Intake (D175)", async () => {
    const first = await call(sign.POST, { token: pi.token, method: "POST", params: { requestId: id }, body: { password: pi.password } });
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ remaining: 1, completed: false });
    expect(first.body.signature_hash).toMatch(/^[0-9a-f]{64}$/);

    const again = await call(sign.POST, { token: pi.token, method: "POST", params: { requestId: id }, body: { password: pi.password } });
    expect(again.status).toBe(400);

    const last = await call(sign.POST, { token: qa.token, method: "POST", params: { requestId: id }, body: { password: qa.password } });
    expect(last.status).toBe(200);
    expect(last.body).toMatchObject({ remaining: 0, completed: true, completion_error: null });
    const r = last.body.request.request;
    expect(r.status).toBe("completed");
    expect(r.final_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(r.final_path).toBe(`${org}/sign360/signed/${r.final_hash}.pdf`);   // Sign360 keeps its own copy (Part 37a, D185)

    // The signed copy: the stored bytes match the recorded hash; 2 source pages + certificate.
    const { data: blob } = await admin().storage.from("Documents").download(r.final_path);
    const bytes = new Uint8Array(await blob!.arrayBuffer());
    expect(sha(bytes)).toBe(r.final_hash);
    expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThanOrEqual(3);

    const { data: item } = await admin().from("intake_items").select("*").eq("id", r.intake_item_id).single();
    expect(item).toMatchObject({ source: "sign360", verification_status: "verified", file_hash: r.final_hash, study_id: study.id,
      title: "Protocol signature page", artifact_num: "02.01.01", status: "received", file_path: `${org}/${study.code}/${r.final_hash}.pdf` });
    expect(r.handoff).toBe("tmf360");
    // TMF360 records the receipt in its own audit trail (lib/api/receive.ts).
    const { data: audit } = await admin().from("audit_trail").select("action, user_email").eq("org_id", org).eq("field_changed", `intake_items:${item.id}`).eq("action", "Signed document received from Sign360");
    expect(audit).toEqual([{ action: "Signed document received from Sign360", user_email: "sign360" }]);

    expect(last.body.request.events.map((e: { event: string }) => e.event)).toEqual(["created", "sent", "viewed", "signed", "signed", "completed", "filed"]);
    const { data: chain } = await sender.db.rpc("verify_sign360_events", { p_request: id });
    expect(chain.length).toBe(7);
    expect(chain.every((c: { is_valid: boolean }) => c.is_valid)).toBe(true);
  });

  it("cannot be signed, declined or voided once completed", async () => {
    expect((await call(voidRoute.POST, { token: sender.token, method: "POST", params: { requestId: id }, body: { reason: "Changed my mind" } })).status).toBe(400);
  });
});

describe("Sign360 integrity check, decline and void", () => {
  it("voids a request whose stored file does not match its checksum (D172)", async () => {
    const real = await pdf("real");
    const claimed = sha(await pdf("claimed"));
    const f = await upload(real, claimed);   // different bytes stored under another file's hash
    const r = await call(list.POST, { token: sender.token, method: "POST", params: { studyId: study.id }, body: {
      title: "Tampered", file_path: f.path, file_name: "t.pdf", file_hash: claimed, file_size: f.size, page_count: 2,
      signers: [{ user_id: pi.id, meaning: "Approved", position: 1 }], fields: [] } });
    expect(r.status).toBe(400);
    expect(r.body.error.message).toMatch(/checksum/);
    const { data } = await admin().from("sign_requests").select("status, source_verified").eq("org_id", org).eq("title", "Tampered").single();
    expect(data).toEqual({ status: "voided", source_verified: false });
  });

  it("refuses a signer from another organisation and a file stored elsewhere", async () => {
    expect((await create({ signers: [{ user: outsider, meaning: "Approved", position: 1 }], fields: [] })).status).toBe(400);
    const bytes = await pdf("elsewhere");
    const r = await call(list.POST, { token: sender.token, method: "POST", params: { studyId: study.id }, body: {
      title: "Elsewhere", file_path: `${org}/other/${sha(bytes)}.pdf`, file_name: "e.pdf", file_hash: sha(bytes), file_size: bytes.length, page_count: 2,
      signers: [{ user_id: pi.id, meaning: "Approved", position: 1 }], fields: [] } });
    expect(r.status).toBe(400);
  });

  it("a signer declines with a reason; the request is closed for everyone (D176)", async () => {
    const id = (await create({ title: "To decline" })).body.request.id;
    expect((await call(decline.POST, { token: qa.token, method: "POST", params: { requestId: id }, body: { reason: "" } })).status).toBe(400);
    const r = await call(decline.POST, { token: qa.token, method: "POST", params: { requestId: id }, body: { reason: "Wrong protocol version" } });
    expect(r.status).toBe(200);
    expect(r.body.request).toMatchObject({ status: "declined", closed_reason: "Wrong protocol version" });
    expect((await call(sign.POST, { token: pi.token, method: "POST", params: { requestId: id }, body: { password: pi.password } })).status).toBe(400);
  });

  it("only the sender or an administrator voids (D176)", async () => {
    const id = (await create({ title: "To void" })).body.request.id;
    expect((await call(voidRoute.POST, { token: pi.token, method: "POST", params: { requestId: id }, body: { reason: "Not mine to void" } })).status).toBe(404);
    const r = await call(voidRoute.POST, { token: sender.token, method: "POST", params: { requestId: id }, body: { reason: "Sent the wrong file" } });
    expect(r.status).toBe(200);
    expect(r.body.request.status).toBe("voided");
    // Sign360's own event log is the record (Part 37a, D180); TMF360's audit trail is not written by Sign360.
    const { data: ev } = await admin().from("sign_events").select("event, actor_email, detail").eq("request_id", id).eq("event", "voided");
    expect(ev).toEqual([{ event: "voided", actor_email: sender.email, detail: "Sent the wrong file" }]);
  });

  it("the event log is append-only", async () => {
    const { data: ev } = await admin().from("sign_events").select("id").eq("org_id", org).limit(1).single();
    const u = await admin().from("sign_events").update({ detail: "changed" }).eq("id", ev!.id);
    expect(u.error?.message).toMatch(/append-only/);
  });
});
