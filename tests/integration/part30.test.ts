// Part 30: certify a scanned batch with one password entry (CCP-07). Each document gets its own signature, record
// and audit entry under the single-document rules; the batch is all or nothing.
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as batch from "@/app/api/v1/studies/[studyId]/certify-batch/route";
import * as certifyOne from "@/app/api/v1/documents/[documentId]/certify/route";
import { Fixtures, admin, call, type TestUser } from "./fixtures";

const fx = new Fixtures();
let org: string;
let lead: TestUser, cra: TestUser;
let study: { id: string; code: string }, other: { id: string; code: string };
const paths: string[] = [];
const checks = { page_count: true, legible: true, complete: true, unaltered: true };

async function seedDoc(title: string, s = study) {
  const bytes = new TextEncoder().encode(`%PDF-1.4 part30 ${title} ${fx.runId}`);
  const hash = createHash("sha256").update(bytes).digest("hex");
  const path = `${org}/${s.code}/${hash}.pdf`;
  await admin().storage.from("Documents").upload(path, bytes, { upsert: true });
  paths.push(path);
  const { data, error } = await admin().from("documents").insert([{ org_id: org, user_id: lead.id, study_id: s.code, status: "Approved", approved_at: new Date().toISOString(),
    approved_by: "seed@example.test", artifact_num: "02.01.02", artifact_name: "Protocol", custom_file_name: title, file_path: path, file_name: `${title}.pdf`, file_hash: hash }]).select("id").single();
  if (error) throw error;
  return data.id as string;
}
const body = (ids: string[], u: TestUser, extra: Record<string, unknown> = {}) =>
  ({ document_ids: ids, method: "paper_scan", source_description: "Site 101 binder, scanned 12 Oct", source_location: "Box 7", checks, password: u.password, ...extra });

beforeAll(async () => {
  org = await fx.org("p30");
  lead = await fx.user("p30-lead", { orgId: org, role: "TMF Lead" });
  cra = await fx.user("p30-cra", { orgId: org, role: "CRA" });
  study = await fx.study(org, "P30");
  other = await fx.study(org, "P30B");
  await fx.member(org, study.code, cra, "CRA");
});

afterAll(async () => {
  const a = admin();
  await a.from("certified_copies").delete().eq("org_id", org);
  await a.from("document_file_versions").delete().eq("org_id", org);
  await a.from("documents").delete().eq("org_id", org);
  if (paths.length) await a.storage.from("Documents").remove(paths);
  await fx.cleanup();
});

describe("bulk certification (CCP-07)", () => {
  it("checks the request: method, study membership and the password", async () => {
    const a = await seedDoc("Batch check A");
    const elsewhere = await seedDoc("Other study doc", other);
    expect((await call(batch.POST, { token: lead.token, method: "POST", params: { studyId: study.id }, body: body([a], lead, { method: "electronic_duplicate" }) })).status).toBe(400);
    const mixed = await call(batch.POST, { token: lead.token, method: "POST", params: { studyId: study.id }, body: body([a, elsewhere], lead) });
    expect(mixed.status).toBe(400);
    expect(JSON.stringify(mixed.body)).toMatch(/not in this study/);
    const wrong = await call(batch.POST, { token: lead.token, method: "POST", params: { studyId: study.id }, body: body([a], lead, { password: "wrong-password" }) });
    expect(JSON.stringify(wrong.body)).toMatch(/password is not correct/);
    expect((await call(batch.POST, { token: lead.token, method: "POST", params: { studyId: study.id }, body: body([a], lead, { checks: { ...checks, legible: false } }) })).status).toBe(400);
    const { data } = await admin().from("certified_copies").select("id").eq("document_id", a);
    expect(data).toEqual([]);
  });

  it("someone who may not certify one document may not certify the batch, and nothing is certified", async () => {
    const a = await seedDoc("Batch cra A"), b = await seedDoc("Batch cra B");
    const r = await call(batch.POST, { token: cra.token, method: "POST", params: { studyId: study.id }, body: body([a, b], cra) });
    expect(r.status).toBe(404);   // a permission failure reads as not found, as for one document
    const { data } = await admin().from("certified_copies").select("id").in("document_id", [a, b]);
    expect(data).toEqual([]);
  });

  it("all or nothing: one already-certified document stops the batch and is named", async () => {
    const a = await seedDoc("Batch mix A"), done = await seedDoc("Already certified");
    const one = await call(certifyOne.POST, { token: lead.token, method: "POST", params: { documentId: done }, body: { method: "paper_scan", source_description: "Original", checks, password: lead.password } });
    expect(one.status).toBe(201);
    const r = await call(batch.POST, { token: lead.token, method: "POST", params: { studyId: study.id }, body: body([a, done], lead) });
    expect(r.status).toBe(400);
    expect(JSON.stringify(r.body)).toMatch(/Nothing was certified: This file version is already certified \(Already certified\)/);
    const { data } = await admin().from("certified_copies").select("id").eq("document_id", a);
    expect(data).toEqual([]);
  });

  it("one password signs every document separately, each bound to its own file", async () => {
    const ids = [await seedDoc("Batch ok A"), await seedDoc("Batch ok B"), await seedDoc("Batch ok C")];
    const unused = async () => (await admin().from("reauth_proofs").select("id").eq("user_id", lead.id).eq("purpose", "certified_copy").is("used_at", null)).data!.length;
    const before = await unused();
    const r = await call(batch.POST, { token: lead.token, method: "POST", params: { studyId: study.id }, body: body(ids, lead) });
    expect(r.status).toBe(200);
    expect(r.body.certified).toBe(3);
    const a = admin();
    const { data: certs } = await a.from("certified_copies").select("document_id, file_hash, method, source_description, signature_event_id").in("document_id", ids);
    expect(certs).toHaveLength(3);
    const { data: sigs } = await a.from("signature_events").select("id, document_id, meaning, signer_id, file_hash").in("id", certs!.map((c) => c.signature_event_id));
    expect(sigs).toHaveLength(3);
    for (const c of certs!) {
      const s = sigs!.find((x) => x.id === c.signature_event_id)!;
      expect(s).toMatchObject({ document_id: c.document_id, meaning: "Certified as a true copy of the original", signer_id: lead.id, file_hash: c.file_hash });
      expect(c).toMatchObject({ method: "paper_scan", source_description: "Site 101 binder, scanned 12 Oct" });
    }
    const { data: docs } = await a.from("documents").select("certified_copy").in("id", ids);
    expect(docs!.every((d) => d.certified_copy)).toBe(true);
    const { data: audit } = await a.from("audit_trail").select("action, document_id").eq("org_id", org).in("action", ["Certified as a true copy (electronic signature)", "Certified a batch of copies (electronic signature)"]);
    expect(audit!.filter((x) => ids.includes(x.document_id))).toHaveLength(3);
    expect(audit!.filter((x) => x.action.startsWith("Certified a batch"))).toHaveLength(1);
    // The batch proof and every proof derived from it are used up: nothing new is left to reuse.
    expect(await unused()).toBe(before);
  });
});
