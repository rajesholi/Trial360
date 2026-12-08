// ISF rebuild Phase 4 (docs/isf/plan.md): AI filing suggestions. The model call is stubbed (setModelRunner), so no API
// credits are spent; everything else (switch, candidates, storage, filing decision, audit) runs on DEV.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, call, type TestUser } from "./fixtures";
import { setModelRunner, type ModelCall } from "@/lib/api/ai";
import * as indexRoute from "@/app/api/v1/isf/index/route";
import * as itemsRoute from "@/app/api/v1/isf/index/[indexId]/items/route";
import * as uploads from "@/app/api/v1/isf/uploads/route";
import * as records from "@/app/api/v1/isf/records/route";
import * as suggestions from "@/app/api/v1/isf/suggestions/route";
import * as aiSettings from "@/app/api/v1/isf/ai-settings/route";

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
let lastCall: ModelCall<unknown> | null = null;
let nextOutput: unknown = null;

async function upload(user: TestUser, content: string, name = "letter.txt") {
  const staging = `${siteId}/staging/${user.id}/${fx.runId}-${Math.random().toString(36).slice(2)}/${name}`;
  const { error } = await user.db.storage.from(BUCKET).upload(staging, new Blob([content], { type: "text/plain" }));
  if (error) throw error;
  return (await call(uploads.POST, { token: user.token, method: "POST", body: { site_id: siteId, study_id: study.id, staging_path: staging, file_name: name } })).body.receipt_id as string;
}
const suggest = (user: TestUser, receipt_id: string) => call(suggestions.POST, { token: user.token, method: "POST", body: { receipt_id } });
const file = (user: TestUser, code: string, receipt_id: string, extra: Record<string, unknown> = {}) =>
  call(records.POST, { token: user.token, method: "POST", body: { item_id: itemId[code], receipt_id, title: "Letter", ...extra } });
const out = (is_trial_record: boolean, list: [string, number][]) => ({
  is_trial_record, overall_reason: "An IRB approval letter for the protocol.", overall_evidence: [{ page: 1, quote: "approved" }],
  suggestions: list.map(([subartifact_code, confidence]) => ({ subartifact_code, confidence, reason: "Says approved", evidence: [{ page: 1, quote: "approved" }] })),
});

beforeAll(async () => {
  setModelRunner(async (c) => { lastCall = c as ModelCall<unknown>; return { output: nextOutput as never, model: "stub-model" }; });
  org = await fx.org("isfai");
  coordinator = await fx.user("isfai-coord", { orgId: org, role: "Site Coordinator" });
  pi = await fx.user("isfai-pi", { orgId: org, role: "Investigator" });
  staff = await fx.user("isfai-staff", { orgId: org, role: "CRA" });
  study = await fx.study(org, "ISFAI");
  await fx.member(org, study.id, pi, "Investigator");
  await fx.member(org, study.id, staff, "CRA");
  const { data, error } = await admin().from("sites").insert([{ org_id: org, site_name: `test-${fx.runId}`, site_code: "S09" }]).select("id").single();
  if (error) throw error;
  siteId = data.id;
  indexId = (await call(indexRoute.POST, { token: coordinator.token, method: "POST", body: { site_id: siteId, study_id: study.id } })).body.index_id;
  const { data: items } = await admin().from("isf_index_items").select("id, subartifact_code").eq("index_id", indexId)
    .in("subartifact_code", ["ISF_05.02.01-02", "ISF_05.02.01-06", "ISF_07.03.08-01", "ISF_14.02.01-01"]);
  for (const i of items!) itemId[i.subartifact_code] = i.id;
});
afterAll(async () => {
  setModelRunner(null);
  const { data } = await admin().from("isf_upload_receipts").select("path").eq("site_id", siteId);
  await admin().storage.from(BUCKET).remove((data ?? []).map((r) => r.path));
  await fx.cleanup();
});

describe("switch", () => {
  it("is off by default", async () => {
    const res = await suggest(coordinator, await upload(coordinator, "IRB approval"));
    expect(res.status).toBe(403);
    expect(res.body.error.message).toMatch(/switched off/);
  });

  it("is switched on only by the PI or ISF owner, with a reason, and audited", async () => {
    expect((await call(aiSettings.POST, { token: staff.token, method: "POST", body: { site_id: siteId, filing_suggestions: true, reason: "Try it" } })).status).toBe(403);
    const ok = await call(aiSettings.POST, { token: coordinator.token, method: "POST", body: { site_id: siteId, filing_suggestions: true, reason: "Pilot AI filing" } });
    expect(ok.status).toBe(200);
    const { data } = await admin().from("isf_audit_trail").select("previous_value, new_value, signature_reason, actor_id").eq("org_id", org).eq("action", "ISF AI filing suggestions switched on").single();
    expect(data).toEqual({ previous_value: "false", new_value: "true", signature_reason: "Pilot AI filing", actor_id: coordinator.id });
  });
});

describe("suggestions", () => {
  let receipt: string;

  it("offers only placeholders that apply, with the decision tree, and stores the result", async () => {
    await call(itemsRoute.POST, { token: coordinator.token, method: "POST", body: { action: "propose_na", artifact_codes: ["ISF_07.03.08"], rationale: "Drug study, no device" }, params: { indexId } });
    await call(itemsRoute.POST, { token: pi.token, method: "POST", body: { action: "decide_na", artifact_codes: ["ISF_07.03.08"], approve: true, password: pi.password }, params: { indexId } });
    receipt = await upload(staff, "The IRB approved protocol version 2 on 1 Oct 2026.");
    nextOutput = out(true, [["ISF_05.02.01-02", 91], ["ISF_05.02.01-06", 40], ["ISF_99.99.99-01", 80], ["ISF_14.02.01-01", 5]]);
    const res = await suggest(staff, receipt);
    expect(res.status).toBe(201);
    expect(lastCall!.text).toContain("IRB approved protocol version 2");
    expect(lastCall!.instructions).toContain("ISF_05.02.01-02 IRB or IEC Decision > Ethics Approval");
    expect(lastCall!.instructions).toContain("Is it an ethics board (IRB / IEC) item? Yes: zone 05");
    expect(lastCall!.instructions).not.toContain("ISF_07.03.08-01");
    expect(res.body).toMatchObject({ outcome: "prefill", is_trial_record: true, model: "stub-model", prompt_version: "isf-file-v1" });
    expect(res.body.suggestions.map((s: { subartifact_code: string }) => s.subartifact_code)).toEqual(["ISF_05.02.01-02", "ISF_05.02.01-06"]);
    expect(res.body.low_confidence_guesses.map((s: { subartifact_code: string }) => s.subartifact_code)).toEqual(["ISF_14.02.01-01"]);
  });

  it("records 'accepted' when the top suggestion is filed", async () => {
    const res = await file(staff, "ISF_05.02.01-02", receipt);
    expect(res.status).toBe(201);
    const { data } = await admin().from("isf_ai_suggestions").select("decision, decided_item_id, record_id, decided_by").eq("receipt_id", receipt).single();
    expect(data).toEqual({ decision: "accepted", decided_item_id: itemId["ISF_05.02.01-02"], record_id: res.body.record_id, decided_by: staff.id });
  });

  it("records 'changed' when the person files somewhere else", async () => {
    const r = await upload(staff, "IRB letter, second copy");
    nextOutput = out(true, [["ISF_05.02.01-02", 75]]);
    await suggest(staff, r);
    await file(staff, "ISF_05.02.01-06", r);
    const { data } = await admin().from("isf_ai_suggestions").select("decision").eq("receipt_id", r).single();
    expect(data!.decision).toBe("changed");
  });

  it("needs a reason to file a document the AI says is not a trial record", async () => {
    const r = await upload(staff, "Grade 4 grammar lesson");
    nextOutput = out(false, [["ISF_14.02.01-01", 10]]);
    expect((await suggest(staff, r)).body.outcome).toBe("not_trial_record");
    const without = await file(staff, "ISF_14.02.01-01", r);
    expect(without.status).toBe(400);
    expect(without.body.error.message).toMatch(/AI flagged this file/);
    const withReason = await file(staff, "ISF_14.02.01-01", r, { ai_override_reason: "Site training handout kept as a file note" });
    expect(withReason.status).toBe(201);
    const { data } = await admin().from("isf_ai_suggestions").select("decision, override_reason").eq("receipt_id", r).single();
    expect(data).toEqual({ decision: "changed", override_reason: "Site training handout kept as a file note" });
  });

  it("is only for the person who uploaded the file", async () => {
    const r = await upload(staff, "Mine");
    expect((await suggest(pi, r)).status).toBe(404);
  });

  it("can't be changed afterwards", async () => {
    const { error } = await admin().from("isf_ai_suggestions").update({ outcome: "suggest" }).eq("receipt_id", receipt);
    expect(error?.message).toMatch(/can't be changed/);
    const del = await admin().from("isf_ai_suggestions").delete().eq("receipt_id", receipt);
    expect(del.error?.message).toMatch(/append-only/);
  });
});
