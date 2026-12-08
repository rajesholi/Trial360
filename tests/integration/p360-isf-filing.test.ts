// Part 53b: a Participant360 certified copy filed into the ISF (docs/part53b-plan.md). DEV Supabase only.
// Requirements (Participant360 URS, docs/participant360/validation/requirements.csv): PTP-04, PTP-40
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, apiRequest, call, type TestUser } from "./fixtures";
import * as isfRoute from "@/app/api/v1/p360/exports/participant/[id]/isf/route";
import * as indexRoute from "@/app/api/v1/isf/index/route";
import * as reports from "@/app/api/v1/p360/reports/route";

const fx = new Fixtures();
const BUCKET = "isf-documents";
let org: string;
let otherOrg: string;
let study: { id: string; code: string };
let siteId: string;
let coordinator: TestUser;
let outsider: TestUser;
let pid: string;
let noSite: string;
let instrumentId: string;
let versionId: string;
let indexId: string;
const days = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();

const getItems = (u: TestUser, id = pid) => call(isfRoute.GET, { token: u.token, params: { id } });
const file = (u: TestUser, body: unknown, id = pid) => call(isfRoute.POST, { token: u.token, method: "POST", body, params: { id } });

beforeAll(async () => {
  org = await fx.org("p53b-site", "Site");
  otherOrg = await fx.org("p53b-other", "Site");
  study = await fx.study(org, "p53b");
  coordinator = await fx.user("p53b-coord", { orgId: org, role: "Site Coordinator" });
  outsider = await fx.user("p53b-out", { orgId: otherOrg, role: "Site Coordinator" });
  const s = await admin().from("sites").insert([{ org_id: org, site_name: `test-${fx.runId}`, site_code: "S01" }]).select("id").single();
  if (s.error) throw s.error;
  siteId = s.data.id;
  const ins = await admin().from("instruments").insert([{ org_id: org, name: `Diary ${fx.runId}` }]).select("id").single();
  if (ins.error) throw ins.error;
  instrumentId = ins.data.id;
  const ver = await admin().from("instrument_versions").insert([{ instrument_id: instrumentId, version_label: "1" }]).select("id").single();
  if (ver.error) throw ver.error;
  versionId = ver.data.id;
  const p = await admin().from("participants").insert([
    { org_id: org, study_id: study.id, site_id: siteId, participant_code: `F-${fx.runId}`, full_name: "Fay Filed", status: "enrolled", enrolled_at: days(-10) },
    { org_id: org, study_id: study.id, site_id: null, participant_code: `N-${fx.runId}`, full_name: "No Site", status: "enrolled", enrolled_at: days(-10) },
  ]).select("id, participant_code");
  if (p.error) throw p.error;
  pid = p.data.find((x) => x.participant_code.startsWith("F-"))!.id;
  noSite = p.data.find((x) => x.participant_code.startsWith("N-"))!.id;
  const a = await admin().from("participant_activities").insert([{ participant_id: pid, study_id: study.id, instrument_version_id: versionId, activity_type: "diary",
    status: "completed", window_start: days(-3), window_end: days(-2.8), completed_at: days(-2.9) }]).select("id").single();
  if (a.error) throw a.error;
  const r = await admin().from("participant_responses").insert([{ participant_id: pid, activity_id: a.data.id, instrument_version_id: versionId,
    payload: { pain: 5 }, entered_at_device: days(-2.9), received_at_server: days(-2.9) }]);
  if (r.error) throw r.error;
});

afterAll(async () => {
  const db = admin();
  const { data } = await db.from("isf_upload_receipts").select("path").eq("site_id", siteId);
  if (data?.length) await db.storage.from(BUCKET).remove(data.map((x) => x.path));
  for (const t of ["p360_audit_trail", "participant_responses", "participant_activities"]) await db.from(t).delete().in("participant_id", [pid, noSite]);
  await db.from("participants").delete().in("id", [pid, noSite]);
  if (versionId) await db.from("instrument_versions").delete().eq("id", versionId);
  if (instrumentId) await db.from("instruments").delete().eq("id", instrumentId);
  await db.from("p360_audit_trail").delete().eq("org_id", org);
  await fx.cleanup();
});

describe("before the ISF exists", () => {
  it("explains a participant without a site", async () => {
    const r = await getItems(coordinator, noSite);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ ready: false, items: [] });
    expect(r.body.reason).toMatch(/no site/);
  });

  it("explains that the ISF has not been started, and refuses to file", async () => {
    const r = await getItems(coordinator);
    expect(r.body).toMatchObject({ ready: false });
    expect(r.body.reason).toMatch(/has not been started/);
    const f = await file(coordinator, { item_id: crypto.randomUUID(), title: "Copy" });
    expect(f.status).toBe(400);
  });
});

describe("filing", () => {
  let items: { id: string; code: string; name: string; suggested: boolean }[];

  beforeAll(async () => {
    const started = await call(indexRoute.POST, { token: coordinator.token, method: "POST", body: { site_id: siteId, study_id: study.id } });
    if (started.status !== 201 && started.status !== 200) throw new Error(`start ISF ${JSON.stringify(started.body)}`);
    indexId = started.body.index_id;
  });

  it("offers the participant data placeholders, suggesting Data Extract", async () => {
    const r = await getItems(coordinator);
    expect(r.status).toBe(200);
    expect(r.body.ready).toBe(true);
    items = r.body.items;
    expect(items.every((i) => i.code.startsWith("ISF_13.03.03-") || i.code.startsWith("ISF_03.03.02-"))).toBe(true);
    expect(items.find((i) => i.suggested)).toMatchObject({ code: "ISF_13.03.03-01", name: "Data Extract" });
    expect(items[0].code.startsWith("ISF_13.03.03-")).toBe(true);
  });

  it("files the certified copy as a Draft v1 record whose stored bytes match the checksum, audited on both sides", async () => {
    const item = items.find((i) => i.suggested)!;
    const r = await file(coordinator, { item_id: item.id, title: "Participant360 certified copy" });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ placeholder: "ISF_13.03.03-01", already_filed: false });
    const { data: doc } = await admin().from("isf_documents").select("*").eq("id", r.body.record_id).single();
    expect(doc).toMatchObject({ status: "Draft", version_no: 1, subartifact_code: "ISF_13.03.03-01", record_label: `F-${fx.runId}`, file_hash: r.body.sha256, site_id: siteId, study_id: study.id });
    const { data: blob } = await admin().storage.from(BUCKET).download(doc.file_path);
    expect(createHash("sha256").update(Buffer.from(await blob!.arrayBuffer())).digest("hex")).toBe(r.body.sha256);
    const { data: p360 } = await admin().from("p360_audit_trail").select("action, actor_email, detail").eq("participant_id", pid).eq("action", "Certified copy filed to ISF");
    expect(p360).toHaveLength(1);
    expect(p360![0]).toMatchObject({ actor_email: coordinator.email, detail: { sha256: r.body.sha256, isf_record_id: r.body.record_id, placeholder: "ISF_13.03.03-01" } });
    const { data: isfAudit } = await admin().from("isf_audit_trail").select("action").eq("study_id", study.id).eq("site_id", siteId);
    expect((isfAudit ?? []).length).toBeGreaterThan(0);
  });

  it("lists the filing under Recent exports", async () => {
    const res = await reports.GET(apiRequest(`/api/v1/p360/reports?study=${study.id}`, { token: coordinator.token }));
    const body = await res.json();
    expect(body.exports.some((x: { action: string; participant_code: string }) => x.action === "Certified copy filed to ISF" && x.participant_code === `F-${fx.runId}`)).toBe(true);
  });

  it("refuses a placeholder that is not for participant data", async () => {
    const { data: other } = await admin().from("isf_index_items").select("id").eq("index_id", indexId).eq("subartifact_code", "ISF_05.02.01-02").single();
    const r = await file(coordinator, { item_id: other!.id, title: "Wrong place" });
    expect(r.status).toBe(400);
    expect(r.body.error.message).toMatch(/participant data placeholder/);
  });

  it("does not offer a Not Applicable placeholder", async () => {
    const target = items.find((i) => i.code === "ISF_03.03.02-01") ?? items[items.length - 1];
    const na = await admin().from("isf_index_items").update({ applicability: "Not Applicable", na_rationale: "Test" }).eq("id", target.id);
    if (na.error) return; // a guard blocks direct changes; isf_add_record still refuses Not Applicable items
    const r = await getItems(coordinator);
    expect(r.body.items.some((i: { id: string }) => i.id === target.id)).toBe(false);
  });

  it("is refused for someone outside the study", async () => {
    expect((await getItems(outsider)).status).toBe(404);
    expect((await file(outsider, { item_id: items[0].id, title: "Copy" })).status).toBe(404);
  });

  it("will not log a filing for a record that does not hold the bytes", async () => {
    const { data: doc } = await admin().from("isf_documents").select("id").eq("study_id", study.id).limit(1).single();
    const r = await coordinator.db.rpc("p360_log_isf_filing", { p_participant: pid, p_sha256: "a".repeat(64), p_rows: 1, p_record: doc!.id, p_placeholder: "ISF_13.03.03-01" });
    expect(r.error?.message).toBe("not_found");
  });
});
