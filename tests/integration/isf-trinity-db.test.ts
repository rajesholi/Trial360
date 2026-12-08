// Part 67a (docs/part67-plan.md): database rules for Ask Trinity on the ISF. Switch (off by default, PI/ISF owner,
// audited); what the AI may read (never participant consent or unblinding); page text and search (current file of
// Approved records only, other organisations see nothing, users can't write); conversations (own only, append-only,
// in order, server time, model name hidden). Rows stay behind on DEV.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, call, type TestUser } from "./fixtures";
import * as indexRoute from "@/app/api/v1/isf/index/route";
import * as uploads from "@/app/api/v1/isf/uploads/route";
import * as records from "@/app/api/v1/isf/records/route";

const fx = new Fixtures();
const BUCKET = "isf-documents";
let org: string;
let otherOrg: string;
let siteId: string;
let study: { id: string; code: string };
let coordinator: TestUser;
let cra: TestUser;
let outsider: TestUser;
const itemId: Record<string, string> = {};
let ethicsDoc: string;
let draftDoc: string;
let consentDoc: string;

async function upload(user: TestUser, content: string) {
  const staging = `${siteId}/staging/${user.id}/${fx.runId}-${Math.random().toString(36).slice(2)}/f.txt`;
  const { error } = await user.db.storage.from(BUCKET).upload(staging, new Blob([content], { type: "text/plain" }));
  if (error) throw error;
  return (await call(uploads.POST, { token: user.token, method: "POST", body: { site_id: siteId, study_id: study.id, staging_path: staging, file_name: "f.txt" } })).body.receipt_id as string;
}
async function file(code: string, content: string) {
  const res = await call(records.POST, { token: coordinator.token, method: "POST", body: { item_id: itemId[code], receipt_id: await upload(coordinator, content), title: `Record ${code}` } });
  expect(res.status).toBe(201);
  return res.body.record_id as string;
}
async function addPages(docId: string, pages: string[], hash?: string) {
  const { data: d } = await admin().from("isf_documents").select("org_id, site_id, study_id, file_hash").eq("id", docId).single();
  const { data: v } = await admin().from("isf_document_versions").select("id").eq("document_id", docId).order("version_no", { ascending: false }).limit(1).single();
  const rows = pages.map((content, i) => ({ version_id: v!.id, document_id: docId, org_id: d!.org_id, site_id: d!.site_id, study_id: d!.study_id,
    file_hash: hash ?? d!.file_hash, page_no: i + 1, content }));
  const { error } = await admin().from("isf_text_pages").upsert(rows, { onConflict: "version_id,page_no" });
  if (error) throw error;
}
const search = (u: TestUser, q: string) => u.db.rpc("isf_search_pages", { p_site: siteId, p_study: study.id, p_query: q, p_limit: 20 });

beforeAll(async () => {
  org = await fx.org("isftri");
  otherOrg = await fx.org("isftri-other");
  coordinator = await fx.user("isftri-coord", { orgId: org, role: "Site Coordinator" });
  cra = await fx.user("isftri-cra", { orgId: org, role: "CRA" });
  outsider = await fx.user("isftri-out", { orgId: otherOrg, role: "Site Coordinator" });
  study = await fx.study(org, "ISFTRI");
  await fx.member(org, study.id, cra, "CRA");
  const { data, error } = await admin().from("sites").insert([{ org_id: org, site_name: `test-${fx.runId}`, site_code: "S67" }]).select("id").single();
  if (error) throw error;
  siteId = data.id;
  const indexId = (await call(indexRoute.POST, { token: coordinator.token, method: "POST", body: { site_id: siteId, study_id: study.id } })).body.index_id;
  const { data: items } = await admin().from("isf_index_items").select("id, subartifact_code").eq("index_id", indexId)
    .in("subartifact_code", ["ISF_03.02.01-08", "ISF_05.02.01-02", "ISF_05.02.01-01"]);
  for (const i of items!) itemId[i.subartifact_code] = i.id;

  ethicsDoc = await file("ISF_05.02.01-02", "IRB approval letter");
  draftDoc = await file("ISF_05.02.01-01", "IRB submission draft");
  consentDoc = await file("ISF_03.02.01-08", "Signed ICF participant 001");
  // Approval goes through e-signature in the product; the fixture sets it directly (service role, DEV only).
  for (const id of [ethicsDoc, consentDoc]) await admin().from("isf_documents").update({ status: "Approved" }).eq("id", id);

  await addPages(ethicsDoc, ["Cover letter from the board.", "The IRB granted continuing approval valid until 30 June 2027."]);
  await addPages(draftDoc, ["Draft submission: continuing approval requested."]);
  // Written by mistake or by an older build: the database must still keep it from the AI and from users.
  await addPages(consentDoc, ["Participant Jane Example signed the ICF; continuing approval of consent version 3."]);
});
afterAll(async () => {
  const { data } = await admin().from("isf_upload_receipts").select("path").eq("site_id", siteId);
  await admin().storage.from(BUCKET).remove((data ?? []).map((r) => r.path));
  await fx.cleanup();
});

describe("Ask Trinity switch", () => {
  it("is off by default and only the PI or ISF owner can change it, with an audit entry", async () => {
    const no = await cra.db.rpc("isf_set_ask_trinity", { p_site_id: siteId, p_enabled: true, p_reason: "Try it" });
    expect(no.error?.message).toMatch(/Only the PI or the ISF owner/);
    const { data: before } = await admin().from("isf_ai_settings").select("ask_trinity").eq("site_id", siteId).maybeSingle();
    expect(before?.ask_trinity ?? false).toBe(false);

    const ok = await coordinator.db.rpc("isf_set_ask_trinity", { p_site_id: siteId, p_enabled: true, p_reason: "Pilot on DEV" });
    expect(ok.error).toBeNull();
    const { data: after } = await admin().from("isf_ai_settings").select("ask_trinity, filing_suggestions").eq("site_id", siteId).single();
    expect(after).toEqual({ ask_trinity: true, filing_suggestions: false });
    const { data: audit } = await admin().from("isf_audit_trail").select("action, previous_value, new_value, signature_reason").eq("site_id", siteId).eq("action", "ISF Ask Trinity switched on");
    expect(audit).toEqual([{ action: "ISF Ask Trinity switched on", previous_value: "false", new_value: "true", signature_reason: "Pilot on DEV" }]);
  });
});

describe("what the AI may read", () => {
  it("never reads participant consent, even for the PI or ISF owner", async () => {
    expect((await coordinator.db.rpc("isf_ai_readable", { p_document_id: ethicsDoc })).data).toBe(true);
    expect((await coordinator.db.rpc("isf_ai_readable", { p_document_id: consentDoc })).data).toBe(false);
    // The owner can see the consent record itself, but not its text through the AI tables.
    expect((await coordinator.db.from("isf_documents").select("id").eq("id", consentDoc)).data).toHaveLength(1);
    expect((await coordinator.db.from("isf_text_pages").select("id").eq("document_id", consentDoc)).data).toEqual([]);
  });
});

describe("page search", () => {
  it("finds pages of Approved records, never Draft, consent or an older file", async () => {
    await addPages(ethicsDoc, ["Old file: approval valid until 2025."], "stale-hash-of-an-older-file");
    const { data, error } = await search(coordinator, "continuing approval");
    expect(error).toBeNull();
    expect(data!.map((h: { document_id: string; page_no: number }) => [h.document_id, h.page_no])).toEqual([[ethicsDoc, 2]]);
    expect(data![0].snippet).toContain("[[");
  });

  it("falls back to any of the words when no page holds them all", async () => {
    const { data } = await search(coordinator, "approval unicornword");
    expect(data!.map((h: { document_id: string }) => h.document_id)).toEqual([ethicsDoc]);
  });

  it("gives site staff the same pages and another organisation nothing", async () => {
    expect((await search(cra, "continuing approval")).data).toHaveLength(1);
    expect((await search(outsider, "continuing approval")).data).toEqual([]);
    expect((await outsider.db.from("isf_text_pages").select("id").eq("document_id", ethicsDoc)).data).toEqual([]);
  });

  it("refuses writes to page text from users", async () => {
    const { data: v } = await admin().from("isf_document_versions").select("id").eq("document_id", ethicsDoc).limit(1).single();
    const ins = await coordinator.db.from("isf_text_pages").insert([{ version_id: v!.id, document_id: ethicsDoc, org_id: org, site_id: siteId, study_id: study.id, file_hash: "x", page_no: 9, content: "injected" }]);
    expect(ins.error).not.toBeNull();
    const upd = await coordinator.db.from("isf_text_pages").update({ content: "changed" }).eq("document_id", ethicsDoc).select("id");
    expect(upd.data ?? []).toEqual([]);
  });
});

describe("conversations", () => {
  let chatId: string;
  beforeAll(async () => {
    const { data, error } = await admin().from("isf_trinity_chats").insert([{ org_id: org, site_id: siteId, study_id: study.id, user_id: coordinator.id, created_at: "2000-01-01T00:00:00Z" }]).select("id, created_at").single();
    if (error) throw error;
    chatId = data.id;
    expect(data.created_at.startsWith("2000")).toBe(false);
  });

  it("adds messages in order only, with server time, and keeps them forever", async () => {
    const first = await admin().from("isf_trinity_messages").insert([{ chat_id: chatId, org_id: org, seq: 1, role: "user", text: "When does IRB approval lapse?", created_at: "2000-01-01T00:00:00Z" }]).select("id, created_at").single();
    expect(first.error).toBeNull();
    expect(first.data!.created_at.startsWith("2000")).toBe(false);
    const skip = await admin().from("isf_trinity_messages").insert([{ chat_id: chatId, org_id: org, seq: 3, role: "ai", text: "x" }]);
    expect(skip.error?.message).toMatch(/in order/);
    const ai = await admin().from("isf_trinity_messages").insert([{ chat_id: chatId, org_id: org, seq: 2, role: "ai", text: "30 June 2027 [R1].", model: "claude-haiku-5-5", prompt_version: "isf-trinity-v1" }]);
    expect(ai.error).toBeNull();
    const change = await admin().from("isf_trinity_messages").update({ text: "rewritten" }).eq("id", first.data!.id);
    expect(change.error?.message).toMatch(/never changed or removed/);
    const del = await admin().from("isf_trinity_messages").delete().eq("id", first.data!.id);
    expect(del.error?.message).toMatch(/never changed or removed/);
    const { data: chat } = await admin().from("isf_trinity_chats").select("message_count").eq("id", chatId).single();
    expect(chat!.message_count).toBe(2);
  });

  it("shows a chat only to its owner, without the model name, and users can't write", async () => {
    const own = await coordinator.db.from("isf_trinity_messages").select("seq, role, text").eq("chat_id", chatId).order("seq");
    expect(own.data).toHaveLength(2);
    expect((await coordinator.db.from("isf_trinity_messages").select("model").eq("chat_id", chatId)).error).not.toBeNull();
    expect((await cra.db.from("isf_trinity_chats").select("id").eq("id", chatId)).data).toEqual([]);
    expect((await cra.db.from("isf_trinity_messages").select("id").eq("chat_id", chatId)).data).toEqual([]);
    const ins = await coordinator.db.from("isf_trinity_messages").insert([{ chat_id: chatId, org_id: org, seq: 3, role: "ai", text: "forged" }]);
    expect(ins.error).not.toBeNull();
    expect((await admin().from("isf_trinity_chats").delete().eq("id", chatId)).error?.message).toMatch(/never deleted/);
  });

  it("records ISF chat cost in the platform's AI cost log", async () => {
    const { error } = await admin().from("trinity_usage").insert([{ org_id: org, study_id: study.id, user_id: coordinator.id, kind: "isf_chat", chat_id: chatId,
      model: "claude-haiku-5-5", input_tokens: 10, output_tokens: 5, cache_read_tokens: 0, cache_write_tokens: 0, lookups: 1, cost_usd: 0.0001 }]);
    expect(error).toBeNull();
  });
});
