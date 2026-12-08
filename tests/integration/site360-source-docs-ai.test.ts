// Part 68c: AI first draft of source documents (DEV only, scripted model: no API spend). Switch off by default and
// audited; refused before any model call for roles that can't write, other organisations, an existing draft and the
// daily limit; the protocol (and CRF) text from the ISF is what the model reads; the output is turned into a draft by
// code (keys, links, flagged leftovers), logged append-only with the protocol hash, costed internally, and marked so
// the PI can't approve until a person has checked every AI item. Users can't write the log or reuse an AI draft.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, call, type TestUser } from "./fixtures";
import { setModelRunner, type ModelCall, type ModelResult } from "@/lib/api/ai";
import { AI_DRAFTS_PER_DAY, SRCDOC_PROMPT_VERSION, type SourceDocsAiOutput } from "@/lib/api/sourceDocsAi";
import { POST as aiRoute } from "@/app/api/v1/site360/source-docs/ai-draft/route";
import { POST as aiSettings } from "@/app/api/v1/isf/ai-settings/route";
import { POST as approveRoute } from "@/app/api/v1/site360/source-docs/versions/[versionId]/approve/route";
import * as indexRoute from "@/app/api/v1/isf/index/route";
import * as uploads from "@/app/api/v1/isf/uploads/route";
import * as records from "@/app/api/v1/isf/records/route";

const fx = new Fixtures();
const BUCKET = "isf-documents";
let org: string, otherOrg: string, siteId: string;
let study: { id: string; code: string };
let coordinator: TestUser, pi: TestUser, auditor: TestUser, outsider: TestUser;
let protocolDoc: string, draftProtocolDoc: string, crfDoc: string;
const itemId: Record<string, string> = {};
const calls: ModelCall<unknown>[] = [];

const OUTPUT: SourceDocsAiOutput = {
  protocol_label: "ABC-123 v2.0, 01-Mar-2026",
  visits: [
    { code: "SCR", name: "Screening", day: -28, window_before: 0, window_after: 0, timing_label: "Day -28 to -1", notes: "Fasting from midnight",
      pages: [12, 13], assessments: ["Informed consent", "Vital signs", "Pregnancy test"] },
    { code: "D1", name: "Day 1", day: 1, window_before: 0, window_after: 0, timing_label: "Day 1", notes: "", pages: [12], assessments: ["vital signs"] },
  ],
  assessments: [
    { name: "Informed consent", task_code: "consent", protocol_ref: "10.1", instructions: "", pages: [40],
      fields: [{ label: "Date consent signed", type: "date", unit: "", options: [], required: true }] },
    { name: "Vital signs", task_code: "vitals", protocol_ref: "8.2", instructions: "Seated after 5 minutes rest", pages: [44, 0, 9999],
      fields: [
        { label: "Systolic BP", type: "number", unit: "mmHg", options: [], required: true },
        { label: "Position", type: "choice", unit: "", options: ["Seated"], required: true },
      ] },
  ],
  uncertain: [{ text: "Footnote c on the schedule (repeat ECG) could not be placed", page: 13 }],
};

async function upload(user: TestUser, content: string, name: string, type: string) {
  const staging = `${siteId}/staging/${user.id}/${fx.runId}-${Math.random().toString(36).slice(2)}/${name}`;
  const { error } = await user.db.storage.from(BUCKET).upload(staging, new Blob([content], { type }));
  if (error) throw error;
  return (await call(uploads.POST, { token: user.token, method: "POST", body: { site_id: siteId, study_id: study.id, staging_path: staging, file_name: name } })).body.receipt_id as string;
}
async function file(code: string, content: string, title: string) {
  const res = await call(records.POST, { token: coordinator.token, method: "POST", body: { item_id: itemId[code], receipt_id: await upload(coordinator, content, "f.txt", "text/plain"), title } });
  expect(res.status).toBe(201);
  return res.body.record_id as string;
}
async function addPages(docId: string, pages: string[]) {
  const { data: d } = await admin().from("isf_documents").select("org_id, site_id, study_id, file_hash").eq("id", docId).single();
  const { data: v } = await admin().from("isf_document_versions").select("id").eq("document_id", docId).order("version_no", { ascending: false }).limit(1).single();
  const rows = pages.map((content, i) => ({ version_id: v!.id, document_id: docId, org_id: d!.org_id, site_id: d!.site_id, study_id: d!.study_id, file_hash: d!.file_hash, page_no: i + 1, content }));
  const { error } = await admin().from("isf_text_pages").upsert(rows, { onConflict: "version_id,page_no" });
  if (error) throw error;
}
const draft = (u: TestUser, body: Record<string, unknown>) => call(aiRoute, { token: u.token, method: "POST", body: { study: study.id, ...body } });
const setSwitch = (u: TestUser, on: boolean, reason = "Sponsor agreed; PI agreed") => call(aiSettings, { token: u.token, method: "POST", body: { site_id: siteId, source_documents: on, reason } });

beforeAll(async () => {
  org = await fx.org("p68c-site", "Site");
  otherOrg = await fx.org("p68c-other", "Site");
  coordinator = await fx.user("p68c-coord", { orgId: org, role: "Site Coordinator" });
  pi = await fx.user("p68c-pi", { orgId: org, role: "Investigator" });
  auditor = await fx.user("p68c-aud", { orgId: org, role: "Auditor" });
  outsider = await fx.user("p68c-out", { orgId: otherOrg, role: "Site Coordinator" });
  study = await fx.study(org, "p68c");
  const db = admin();
  siteId = (await db.from("sites").insert([{ org_id: org, site_name: `p68c-${fx.runId}`, site_code: "102", pi_name: "Dr Pat Lee" }]).select("id").single()).data!.id;
  await db.from("site_studies").insert([{ org_id: org, site_id: siteId, study_id: study.id, status: "Active" }]);
  const { error } = await db.from("study_members").insert([
    { org_id: org, study_id: study.id, user_id: coordinator.id, email: coordinator.email, full_name: "Coord", role: "CRC", is_active: true },
    { org_id: org, study_id: study.id, user_id: pi.id, email: pi.email, full_name: "PI", role: "PI", is_active: true }]);
  if (error) throw error;
  const indexId = (await call(indexRoute.POST, { token: coordinator.token, method: "POST", body: { site_id: siteId, study_id: study.id } })).body.index_id;
  const { data: items } = await db.from("isf_index_items").select("id, subartifact_code").eq("index_id", indexId).in("subartifact_code", ["ISF_02.04.01-01", "ISF_02.04.02-01", "ISF_01.05.16-02"]);
  for (const i of items!) itemId[i.subartifact_code] = i.id;

  const filler = "The investigator performs each procedure as described in this section. ".repeat(12);
  protocolDoc = await file("ISF_02.04.01-01", "Protocol ABC-123", "Protocol ABC-123 v2.0");
  draftProtocolDoc = await file("ISF_02.04.02-01", "Amendment 1", "Amendment 1 (draft)");
  crfDoc = await file("ISF_01.05.16-02", "Sample CRF", "Sample CRF v1");
  // Approval goes through e-signature in the product; the fixture sets it directly (service role, DEV only).
  for (const id of [protocolDoc, crfDoc]) await db.from("isf_documents").update({ status: "Approved" }).eq("id", id);
  await addPages(protocolDoc, [`Protocol ABC-123 version 2.0. ${filler}`, `Schedule of assessments: Screening, Day 1. ${filler}`]);
  await addPages(crfDoc, [`Vital signs page: systolic, diastolic. ${filler}`]);

  setModelRunner(async <T,>(c: ModelCall<T>): Promise<ModelResult<T>> => {
    calls.push(c as ModelCall<unknown>);
    return { output: structuredClone(OUTPUT) as T, model: "scripted-srcdoc", usage: { input_tokens: 12000, output_tokens: 3000, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } as never };
  });
});

afterAll(async () => {
  setModelRunner(null);
  const db = admin();
  const { data } = await db.from("isf_upload_receipts").select("path").eq("site_id", siteId);
  if (data?.length) await db.storage.from(BUCKET).remove(data.map((x) => x.path));
  // Plans, versions, AI drafts and ISF records can't be deleted; they stay on DEV as test evidence.
  await db.from("site_studies").delete().eq("site_id", siteId);
  await fx.cleanup();
});

describe("the switch", () => {
  it("is off by default: no model call", async () => {
    const r = await draft(coordinator, { protocol_record: protocolDoc, name: "Source docs P68c" });
    expect(r.status).toBe(403);
    expect(calls.length).toBe(0);
  });

  it("an auditor can't switch it on; the coordinator can, with a reason, and it is audited", async () => {
    expect((await setSwitch(auditor, true)).status).toBe(403);
    expect((await setSwitch(coordinator, true, "x")).status).toBe(400);
    const r = await setSwitch(coordinator, true);
    expect(r.status).toBe(200);
    const { data } = await admin().from("isf_audit_trail").select("action, new_value, signature_reason").eq("site_id", siteId).like("action", "AI source document drafts%");
    expect(data).toEqual([{ action: "AI source document drafts switched on", new_value: "true", signature_reason: "Sponsor agreed; PI agreed" }]);
  });
});

describe("refused before any model call", () => {
  it("for an auditor, another organisation, a bad protocol choice, and a Draft text protocol", async () => {
    expect((await draft(auditor, { protocol_record: protocolDoc, name: "X source docs" })).status).toBe(403);
    expect((await draft(outsider, { protocol_record: protocolDoc, name: "X source docs" })).status).toBe(404);
    expect((await draft(coordinator, { protocol_record: crfDoc, name: "X source docs" })).status).toBe(400); // a CRF is not a protocol
    expect((await draft(coordinator, { protocol_record: protocolDoc })).status).toBe(400); // first draft needs a name
    expect((await draft(coordinator, { protocol_record: protocolDoc, name: "X", created_at: "2000-01-01" })).status).toBe(400); // strict body
    const d = await draft(coordinator, { protocol_record: draftProtocolDoc, name: "X source docs" });
    expect(d.status).toBe(400); // no readable text (not Approved) and not a PDF
    expect(calls.length).toBe(0);
  });
});

describe("the AI draft", () => {
  let versionId: string;

  it("reads the protocol and CRF text and makes draft v1 with AI marks", async () => {
    const r = await draft(coordinator, { protocol_record: protocolDoc, crf_record: crfDoc, name: "Source docs P68c" });
    expect(r.status).toBe(201);
    expect(calls.length).toBe(1);
    const sent = calls[0] as ModelCall<unknown>;
    expect(sent.text).toContain("=== PROTOCOL ===");
    expect(sent.text).toContain("[Page 2]\nSchedule of assessments");
    expect(sent.text).toContain("=== SAMPLE CRF");
    expect(sent.instructions).toContain("Never invent a visit");
    expect(r.body).toMatchObject({ visits: 2, assessments: 2, crf_used: true, crf_skipped: false, prompt_version: SRCDOC_PROMPT_VERSION });
    expect(JSON.stringify(r.body)).not.toMatch(/cost|tokens/);
    versionId = r.body.version.id;

    const { data: v } = await admin().from("visit_plan_versions").select("status, version_no, content, ai_draft_id, protocol_record_id, crf_record_id, protocol_label, created_by_email").eq("id", versionId).single();
    expect(v).toMatchObject({ status: "draft", version_no: 1, protocol_record_id: protocolDoc, crf_record_id: crfDoc, protocol_label: "ABC-123 v2.0, 01-Mar-2026", created_by_email: coordinator.email });
    const c = v!.content;
    const [icf, vit] = c.assessments;
    expect(vit.ai).toEqual({ pages: [44], confirmed: false }); // impossible page numbers dropped
    expect(vit.fields.find((f: { label: string }) => f.label === "Position").type).toBe("text"); // one option is not a choice
    expect(c.visits[0]).toMatchObject({ code: "SCR", day: -28, assessments: [icf.key, vit.key], ai: { pages: [12, 13], confirmed: false } });
    expect(c.visits[1].assessments).toEqual([vit.key]); // matched by name, ignoring case
    const notes = c.uncertain.map((u: { text: string }) => u.text).join(" | ");
    expect(notes).toContain("Footnote c");
    expect(notes).toContain('"Pregnancy test" is in the schedule but has no assessment entry');
  });

  it("is logged append-only with the protocol hash, and costed internally", async () => {
    const { data: v } = await admin().from("visit_plan_versions").select("ai_draft_id, plan_id").eq("id", versionId).single();
    const { data: log } = await admin().from("visit_plan_ai_drafts").select("*").eq("id", v!.ai_draft_id).single();
    const { data: doc } = await admin().from("isf_documents").select("file_hash").eq("id", protocolDoc).single();
    expect(log).toMatchObject({ version_id: versionId, plan_id: v!.plan_id, protocol_sha256: doc!.file_hash, crf_record_id: crfDoc, input_kind: "text", pages_sent: 3,
      model: "scripted-srcdoc", prompt_version: SRCDOC_PROMPT_VERSION, requested_by: coordinator.id });
    expect(log!.removed.length).toBe(2);
    const { data: usage } = await admin().from("trinity_usage").select("kind, input_tokens, output_tokens, cost_usd").eq("org_id", org).eq("kind", "source_docs");
    expect(usage).toHaveLength(1);
    expect(usage![0]).toMatchObject({ input_tokens: 12000, output_tokens: 3000 });
    // Users can't read the cost log; nobody can change or delete the AI log.
    expect((await coordinator.db.from("trinity_usage").select("id").eq("org_id", org)).data).toEqual([]);
    expect((await admin().from("visit_plan_ai_drafts").update({ model: "changed" }).eq("id", log!.id)).error).not.toBeNull();
    expect((await admin().from("visit_plan_ai_drafts").delete().eq("id", log!.id)).error).not.toBeNull();
    const { data: a } = await admin().from("site360_audit_trail").select("action").eq("entity_id", versionId);
    expect(a?.map((x) => x.action)).toContain("Source documents drafted by AI");
  });

  it("users can't write the log or reuse an AI draft", async () => {
    const { data: v } = await admin().from("visit_plan_versions").select("ai_draft_id").eq("id", versionId).single();
    const ins = await coordinator.db.from("visit_plan_ai_drafts").insert([{ org_id: org, site_id: siteId, study_id: study.id, protocol_record_id: protocolDoc, protocol_sha256: "x", input_kind: "text", model: "m", prompt_version: "p", output: { visits: [], assessments: [] }, requested_by: coordinator.id }]);
    expect(ins.error).not.toBeNull();
    // Discard the draft so draft_exists doesn't hide the real reason.
    await coordinator.db.rpc("site360_vp_discard_draft", { p_version: versionId, p_reason: "Test: try to reuse the AI draft" });
    const reuse = await coordinator.db.rpc("site360_vp_ai_draft", { p_study: study.id, p_name: null, p_ai_draft: v!.ai_draft_id, p_protocol_label: null });
    expect(reuse.error?.message).toBe("not_found");
    const made = await coordinator.db.rpc("site360_vp_ai_draft", { p_study: study.id, p_name: null, p_ai_draft: crypto.randomUUID(), p_protocol_label: null });
    expect(made.error?.message).toBe("not_found");
  });

  it("a second AI draft is v2; while a draft exists, the AI is not asked again", async () => {
    const r = await draft(coordinator, { protocol_record: protocolDoc });
    expect(r.status).toBe(201);
    expect(r.body.version.version_no).toBe(2);
    versionId = r.body.version.id;
    const before = calls.length;
    expect((await draft(coordinator, { protocol_record: protocolDoc })).status).toBe(409);
    expect(calls.length).toBe(before);
  });

  it("the PI can't approve until a person has checked every AI item", async () => {
    const { data: v } = await admin().from("visit_plan_versions").select("row_version").eq("id", versionId).single();
    const r = await call(approveRoute, { token: pi.token, method: "POST", body: { row_version: v!.row_version, password: pi.password }, params: { versionId } });
    expect(r.status).toBe(400);
    expect(JSON.stringify(r.body)).toContain("not been checked by a person");
  });

  it("switching off stops new drafts", async () => {
    await coordinator.db.rpc("site360_vp_discard_draft", { p_version: versionId, p_reason: "Test: switch off" });
    expect((await setSwitch(pi, false, "Pilot over")).status).toBe(200);
    const before = calls.length;
    expect((await draft(coordinator, { protocol_record: protocolDoc })).status).toBe(403);
    expect(calls.length).toBe(before);
  });

  it(`stops at ${AI_DRAFTS_PER_DAY} AI drafts per site per day`, async () => {
    await setSwitch(pi, true, "Pilot again");
    const { data: last } = await admin().from("visit_plan_ai_drafts").select("*").eq("site_id", siteId).limit(1).single();
    const { count } = await admin().from("visit_plan_ai_drafts").select("id", { count: "exact", head: true }).eq("site_id", siteId);
    const rows = Array.from({ length: AI_DRAFTS_PER_DAY - (count ?? 0) }, () => ({ ...Object.fromEntries(Object.entries(last!).filter(([k]) => k !== "id" && k !== "created_at")), plan_id: null, version_id: null }));
    if (rows.length) expect((await admin().from("visit_plan_ai_drafts").insert(rows)).error).toBeNull();
    const before = calls.length;
    const r = await draft(coordinator, { protocol_record: protocolDoc });
    expect(r.status).toBe(429);
    expect(calls.length).toBe(before);
  });
});
