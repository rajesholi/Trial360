// Part 33c — document check-out / check-in (D151).
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as checkout from "@/app/api/v1/documents/[documentId]/checkout/route";
import * as newFile from "@/app/api/v1/documents/[documentId]/file/route";
import { Fixtures, admin, call, type TestUser } from "./fixtures";

const fx = new Fixtures();
let org: string;
let holder: TestUser, colleague: TestUser, sysAdmin: TestUser, reader: TestUser;
let study: { id: string; code: string };
let docId: string;
const paths: string[] = [];
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

async function store(content: string) {
  const path = `${org}/${study.code}/${sha(content)}.txt`;
  paths.push(path);
  const { error } = await sysAdmin.db.storage.from("Documents").upload(path, new Blob([content]));
  if (error) throw error;
  return path;
}
const post = (u: TestUser, body: Record<string, string>) => call(checkout.POST, { token: u.token, method: "POST", params: { documentId: docId }, body });

beforeAll(async () => {
  org = await fx.org("p33c");
  holder = await fx.user("p33c-holder", { orgId: org, role: "TMF Lead" });
  colleague = await fx.user("p33c-colleague", { orgId: org, role: "Clinical Trial Manager" });
  sysAdmin = await fx.user("p33c-admin", { orgId: org, role: "System Administrator" });
  reader = await fx.user("p33c-auditor", { orgId: org, role: "Auditor" });
  study = await fx.study(org, "CO");
  await fx.member(org, study.code, colleague, "Clinical Trial Manager");
  await fx.member(org, study.code, reader, "Auditor");
  const content = `protocol v1 ${fx.runId}`;
  const path = await store(content);
  const { data, error } = await admin().from("documents").insert([{ org_id: org, user_id: holder.id, study_id: study.code, artifact_name: "Protocol",
    status: "Draft", file_path: path, file_name: "protocol.txt", file_hash: sha(content), file_size_bytes: content.length }]).select("id").single();
  if (error) throw error;
  docId = data.id;
});
afterAll(async () => {
  if (paths.length) await admin().storage.from("Documents").remove(paths);
  await admin().from("documents").update({ checked_out_by: null, checked_out_at: null, checkout_note: null }).eq("id", docId);
  await admin().from("documents").delete().eq("id", docId);
  await fx.cleanup();
});

describe("check-out / check-in (D151)", () => {
  it("only people who may upload can check out; the lock columns cannot be written directly", async () => {
    expect((await post(reader, { action: "checkout" })).status).toBe(403);
    const { error } = await holder.db.from("documents").update({ checked_out_by: holder.id }).eq("id", docId);
    expect(error?.message).toMatch(/Check out \/ Check in/);
  });

  it("checks out with a note; others see who holds it", async () => {
    const r = await post(holder, { action: "checkout", note: "Updating section 5" });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ checked_out: true, by_me: true, note: "Updating section 5" });
    const seen = await call(checkout.GET, { token: colleague.token, params: { documentId: docId } });
    expect(seen.body).toMatchObject({ checked_out: true, by_me: false, holder: expect.stringContaining("p33c-holder"), can_checkout: false, can_release: false });
    expect((await post(colleague, { action: "checkout" })).body.error.message).toMatch(/already checked out/);
  });

  it("nobody else can change the document while it is checked out; the holder can", async () => {
    const { error } = await colleague.db.from("documents").update({ custom_file_name: "Edited by someone else" }).eq("id", docId);
    expect(error?.message).toMatch(/checked out by .* since .* UTC/);
    const content = `protocol v2 by colleague ${fx.runId}`;
    const r = await call(newFile.POST, { token: colleague.token, method: "POST", params: { documentId: docId },
      body: { file_path: await store(content), file_name: "protocol-v2.txt", file_hash: sha(content) } });
    expect(r.status).toBe(400);
    expect(r.body.error.message).toMatch(/checked out by/);
    const own = await holder.db.from("documents").update({ custom_file_name: "Protocol (section 5 in progress)" }).eq("id", docId);
    expect(own.error).toBeNull();
    expect((await post(colleague, { action: "cancel" })).body.error.message).toMatch(/Only the person who checked the document out/);
  });

  it("a new file from the holder checks the document in, audited", async () => {
    const content = `protocol v2 ${fx.runId}`;
    const r = await call(newFile.POST, { token: holder.token, method: "POST", params: { documentId: docId },
      body: { file_path: await store(content), file_name: "protocol-v2.txt", file_hash: sha(content) } });
    expect(r.status).toBe(200);
    expect((await call(checkout.GET, { token: holder.token, params: { documentId: docId } })).body.checked_out).toBe(false);
    const { data: audit } = await admin().from("audit_trail").select("action").eq("document_id", docId).in("action", ["Document checked out", "Document checked in"]);
    expect(audit!.map((a) => a.action).sort()).toEqual(["Document checked in", "Document checked out"]);
  });

  it("an administrator releases someone else's check-out with a reason", async () => {
    expect((await post(colleague, { action: "checkout" })).status).toBe(200);
    expect((await post(holder, { action: "release", reason: "On leave" })).status).toBe(403);
    expect((await post(sysAdmin, { action: "release", reason: "" })).status).toBe(400);
    const r = await post(sysAdmin, { action: "release", reason: "Colleague on leave, work continues" });
    expect(r.status).toBe(200);
    expect(r.body.checked_out).toBe(false);
    const { data } = await admin().from("audit_trail").select("signature_reason").eq("document_id", docId).eq("action", "Check-out released by administrator");
    expect(data).toEqual([{ signature_reason: "Colleague on leave, work continues" }]);
  });

  it("the holder must check in before the status changes", async () => {
    expect((await post(holder, { action: "checkout" })).status).toBe(200);
    const { error } = await holder.db.rpc("submit_for_qc", { p_document: docId, p_comment: null });
    expect(error?.message ?? "").toMatch(/Check the document in/);
    expect((await post(holder, { action: "cancel" })).body.checked_out).toBe(false);
  });
});
