// Fix 1 (docs/fix1-plan.md): files received by email or the ingest API get a record-type suggestion on receipt,
// from PDFs, images and text files; nobody asked, so the result records the trigger. The model is stubbed.
import { createHmac } from "node:crypto";
import { PDFDocument } from "pdf-lib";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import * as inbound from "@/app/api/inbound/email/route";
import * as settings from "@/app/api/v1/studies/[studyId]/intake-email/route";
import * as aiSettings from "@/app/api/v1/ai-settings/route";
import { classifyOnReceipt, setModelRunner, type ModelCall } from "@/lib/api/ai";
import { Fixtures, admin, call, type TestUser } from "./fixtures";

const fx = new Fixtures();
let org: string;
let lead: TestUser, sysadmin: TestUser;
let study: { id: string; code: string };
let alias: string;
let artifact: string;
let calls: ModelCall<unknown>[] = [];
let failModel = false;
const SECRET = "test-inbound-secret";
const DOMAIN = "in.example.test";

function post(payload: unknown) {
  const raw = JSON.stringify(payload);
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = createHmac("sha256", SECRET).update(`${ts}.${raw}`).digest("hex");
  return inbound.POST(new Request("http://localhost/api/inbound/email", { method: "POST", body: raw, headers: { "x-tmf360-timestamp": ts, "x-tmf360-signature": `sha256=${sig}` } }));
}
const b64 = (s: string) => Buffer.from(s).toString("base64");
async function pdfB64(seed: string) {
  const d = await PDFDocument.create(); d.addPage([200, 200]); d.setTitle(seed);
  return Buffer.from(await d.save()).toString("base64");
}
const mail = (n: string, attachments: { filename: string; content_type?: string; content_base64: string }[]) =>
  post({ message_id: `${n}-${fx.runId}`, to: `${alias}@${DOMAIN}`, from: "dr.lee@site101.example.org", subject: n, attachments });
const recsFor = async (fileName: string) => {
  const { data: item } = await admin().from("intake_items").select("id").eq("org_id", org).eq("file_name", fileName).single();
  const { data } = await admin().from("ai_recommendations").select("requested_by, config, evidence, output").eq("intake_item_id", item!.id);
  return { itemId: item!.id as string, recs: data ?? [] };
};

beforeAll(async () => {
  process.env.INBOUND_EMAIL_DOMAIN = DOMAIN;
  process.env.INBOUND_EMAIL_SECRET = SECRET;
  org = await fx.org("rcpt");
  lead = await fx.user("rcpt-lead", { orgId: org, role: "TMF Lead" });
  sysadmin = await fx.user("rcpt-admin", { orgId: org, role: "Sponsor Admin" });
  study = await fx.study(org, "RCPT");
  const { error } = await lead.db.rpc("seed_study_tmf_config", { p_study_code: study.code });
  if (error) throw error;
  artifact = (await admin().from("tmf_config").select("artifact_num").eq("study_id", study.code).eq("type", "artifact").eq("is_enabled", true).order("artifact_num").limit(1).single()).data!.artifact_num;
  alias = `rcpt-${fx.runId}`.toLowerCase().slice(0, 30);
  const set = (body: Record<string, unknown>) => call(settings.POST, { token: lead.token, method: "POST", params: { studyId: study.id }, body });
  expect((await set({ action: "set_address", alias, enabled: true, reason: "Study inbox" })).status).toBe(200);
  expect((await set({ action: "add_sender", sender: "site101.example.org", reason: "Site 101 staff" })).status).toBe(200);
  setModelRunner(async <T,>(c: ModelCall<T>) => {
    calls.push(c as ModelCall<unknown>);
    if (failModel) throw new Error("AI service down");
    return { model: "claude-test-1", output: { is_trial_record: true, overall_reason: "A monitoring visit report", overall_evidence: [{ page: 2, quote: "Monitoring visit" }],
      suggestions: [{ artifact_num: artifact, confidence: 91, reason: "Title says so", evidence: [{ page: 2, quote: "Visit report" }] }] } as T };
  });
});
afterEach(() => { calls = []; failModel = false; });
afterAll(async () => {
  setModelRunner(null);
  await admin().from("ai_settings").delete().eq("org_id", org);
  const { data } = await admin().from("intake_items").select("file_path").eq("org_id", org);
  const paths = (data ?? []).map((i) => i.file_path).filter(Boolean) as string[];
  if (paths.length) await admin().storage.from("Documents").remove(paths);
  await fx.cleanup();
});

describe("classification on receipt (Fix 1)", () => {
  it("an email's PDF and text attachments are classified automatically; a TIFF is not", async () => {
    const r = await mail("m1", [
      { filename: "mvr.pdf", content_type: "application/pdf", content_base64: await pdfB64("mvr") },
      { filename: "notes.txt", content_type: "text/plain", content_base64: b64(`Monitoring visit notes for site 101 ${fx.runId}`) },
      { filename: "scan.tiff", content_type: "image/tiff", content_base64: b64(`II*\0 ${fx.runId}`) },
    ]);
    expect(r.status).toBe(200);
    expect(calls).toHaveLength(2);
    expect(calls.some((c) => c.pdf && c.pdf.length > 0)).toBe(true);
    expect(calls.find((c) => c.text !== undefined)!.text).toContain("Monitoring visit notes for site 101");

    const pdf = await recsFor("mvr.pdf");
    expect(pdf.recs).toHaveLength(1);
    expect(pdf.recs[0]).toMatchObject({ requested_by: null, config: { trigger: "email", input: "pdf" }, output: { outcome: "prefill" } });
    expect(pdf.recs[0].evidence).toContainEqual({ page: 2, quote: "Visit report", artifact_num: artifact });

    const txt = await recsFor("notes.txt");
    expect(txt.recs[0]).toMatchObject({ requested_by: null, config: { trigger: "email", input: "text" } });
    expect(txt.recs[0].evidence).toEqual([{ page: null, quote: "Monitoring visit" }, { page: null, quote: "Visit report", artifact_num: artifact }]);

    expect((await recsFor("scan.tiff")).recs).toEqual([]);
  });

  it("an AI failure never fails the email; the item is there without a suggestion", async () => {
    failModel = true;
    const r = await mail("m2", [{ filename: "late.pdf", content_type: "application/pdf", content_base64: await pdfB64("late") }]);
    expect(r.status).toBe(200);
    expect((await r.json()).results[0]).toMatchObject({ status: "accepted", items: 1 });
    expect((await recsFor("late.pdf")).recs).toEqual([]);
  });

  it("files received through the API are recorded as automatic (API)", async () => {
    const r = await mail("m3", [{ filename: "api-like.pdf", content_type: "application/pdf", content_base64: await pdfB64("api") }]);
    expect(r.status).toBe(200);
    const { itemId } = await recsFor("api-like.pdf");
    await classifyOnReceipt([itemId], "api");
    const { recs } = await recsFor("api-like.pdf");
    expect(recs.map((x) => x.config.trigger).sort()).toEqual(["api", "email"]);
  });

  it("nothing is sent to the AI while classification is switched off", async () => {
    expect((await call(aiSettings.PUT, { token: sysadmin.token, method: "PUT", body: { feature: "classification", enabled: false, reason: "Not for this pilot" } })).status).toBe(200);
    const r = await mail("m4", [{ filename: "off.pdf", content_type: "application/pdf", content_base64: await pdfB64("off") }]);
    expect(r.status).toBe(200);
    expect(calls).toHaveLength(0);
    expect((await recsFor("off.pdf")).recs).toEqual([]);
  });

  it("only automatic results may have no requester", async () => {
    const { itemId } = await recsFor("off.pdf");
    const { error } = await admin().from("ai_recommendations").insert([{ org_id: org, study_id: study.id, feature: "classification", intake_item_id: itemId,
      model: "x", model_version: "x", prompt_version: "x", output: {}, config: {}, requested_by: null }]);
    expect(error?.message).toMatch(/requested_by_or_trigger/);
  });
});
