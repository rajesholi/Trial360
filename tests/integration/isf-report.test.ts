// ISF rebuild Phase 6a (docs/isf/plan.md): the ISF Index report. Read as the user (restricted sections respected),
// lists every placeholder and record with its SHA-256, and every download is in the ISF audit trail. Rows stay on DEV.
import JSZip from "jszip";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, apiRequest, call, type TestUser } from "./fixtures";
import * as indexRoute from "@/app/api/v1/isf/index/route";
import * as report from "@/app/api/v1/isf/index/[indexId]/report/route";
import * as uploads from "@/app/api/v1/isf/uploads/route";
import * as records from "@/app/api/v1/isf/records/route";

const fx = new Fixtures();
const BUCKET = "isf-documents";
let org: string;
let siteId: string;
let study: { id: string; code: string };
let coordinator: TestUser;
let staff: TestUser;
let outsider: TestUser;
let indexId: string;
const itemId: Record<string, string> = {};

async function file(user: TestUser, code: string, title: string) {
  const staging = `${siteId}/staging/${user.id}/${fx.runId}-${Math.random().toString(36).slice(2)}/f.txt`;
  const up = await user.db.storage.from(BUCKET).upload(staging, new Blob([`${title} ${Math.random()}`], { type: "text/plain" }));
  if (up.error) throw up.error;
  const receipt = (await call(uploads.POST, { token: user.token, method: "POST", body: { site_id: siteId, study_id: study.id, staging_path: staging, file_name: "f.txt" } })).body.receipt_id;
  const res = await call(records.POST, { token: user.token, method: "POST", body: { item_id: itemId[code], receipt_id: receipt, title } });
  expect(res.status).toBe(201);
  return res.body.record_id as string;
}

/** Downloads the report as `user` and returns each sheet's rows as arrays of cell text. */
async function download(user: TestUser) {
  const res = await report.GET(apiRequest(`/api/v1/isf/index/${indexId}/report`, { token: user.token }), { params: Promise.resolve({ indexId }) });
  if (res.status !== 200) return { status: res.status, sheets: {} as Record<string, string[][]> };
  const zip = await JSZip.loadAsync(await res.arrayBuffer());
  const wb = await zip.file("xl/workbook.xml")!.async("string");
  const names = [...wb.matchAll(/<sheet name="([^"]+)"/g)].map((m) => m[1]);
  const sheets: Record<string, string[][]> = {};
  for (const [i, name] of names.entries()) {
    const xml = await zip.file(`xl/worksheets/sheet${i + 1}.xml`)!.async("string");
    sheets[name] = [...xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)].map((r) => [...r[1].matchAll(/<c [^>]*>([\s\S]*?)<\/c>/g)]
      .map((c) => (c[1].match(/<t[^>]*>([\s\S]*?)<\/t>/)?.[1] ?? c[1].match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? "")));
  }
  return { status: res.status, type: res.headers.get("content-type"), disposition: res.headers.get("content-disposition"), sheets };
}

beforeAll(async () => {
  org = await fx.org("isfrep");
  coordinator = await fx.user("isfrep-coord", { orgId: org, role: "Site Coordinator" });
  staff = await fx.user("isfrep-cra", { orgId: org, role: "CRA" });
  const otherOrg = await fx.org("isfrep-other");
  outsider = await fx.user("isfrep-out", { orgId: otherOrg, role: "Site Coordinator" });
  study = await fx.study(org, "ISFREP");
  await fx.member(org, study.id, staff, "CRA");
  const { data, error } = await admin().from("sites").insert([{ org_id: org, site_name: `test-${fx.runId}`, site_code: "S09" }]).select("id").single();
  if (error) throw error;
  siteId = data.id;
  indexId = (await call(indexRoute.POST, { token: coordinator.token, method: "POST", body: { site_id: siteId, study_id: study.id } })).body.index_id;
  const { data: items } = await admin().from("isf_index_items").select("id, subartifact_code").eq("index_id", indexId)
    .in("subartifact_code", ["ISF_03.02.01-08", "ISF_05.02.01-02"]);
  for (const i of items!) itemId[i.subartifact_code] = i.id;
  await file(coordinator, "ISF_05.02.01-02", "PI CV Dr Report");
  await file(coordinator, "ISF_03.02.01-08", "Signed ICF participant 007");
});
afterAll(async () => {
  const { data } = await admin().from("isf_upload_receipts").select("path").eq("site_id", siteId);
  await admin().storage.from(BUCKET).remove((data ?? []).map((r) => r.path));
  await fx.cleanup();
});

describe("ISF Index report", () => {
  it("downloads an Excel workbook with a summary, every placeholder and every record", async () => {
    const r = await download(coordinator);
    expect(r.status).toBe(200);
    expect(r.type).toMatch(/spreadsheetml/);
    expect(r.disposition).toMatch(/ISF_Index_\d{4}-\d{2}-\d{2}\.xlsx/);
    expect(Object.keys(r.sheets)).toEqual(["Summary", "ISF Index", "Records"]);
    const { count } = await admin().from("isf_index_items").select("id", { count: "exact", head: true }).eq("index_id", indexId);
    expect(r.sheets["ISF Index"].length - 1).toBe(count);
    // Empty cells are not written, so look values up within the row rather than by column position.
    const titles = r.sheets.Records.slice(1).map((row) => row[1]);
    expect(titles).toEqual(expect.arrayContaining(["PI CV Dr Report", "Signed ICF participant 007"]));
    const cv = r.sheets.Records.find((row) => row[1] === "PI CV Dr Report")!;
    expect(cv.some((v) => /^[0-9a-f]{64}$/.test(v))).toBe(true);
    const placeholder = r.sheets["ISF Index"].find((row) => row.includes("ISF_05.02.01-02"))!;
    expect(placeholder).toContain("Filed");
  });

  it("shows site staff only what they may see: restricted consent records are left out", async () => {
    const r = await download(staff);
    expect(r.status).toBe(200);
    const titles = r.sheets.Records.slice(1).map((row) => row[1]);
    expect(titles).toContain("PI CV Dr Report");
    expect(titles).not.toContain("Signed ICF participant 007");
  });

  it("records every download in the ISF audit trail", async () => {
    const { data } = await admin().from("isf_audit_trail").select("action, new_value").eq("org_id", org).eq("action", "ISF Index report exported");
    expect(data!.length).toBeGreaterThanOrEqual(2);
    expect(data!.map((a) => a.new_value)).toEqual(expect.arrayContaining([expect.stringMatching(/placeholders, 2 records/), expect.stringMatching(/placeholders, 1 records/)]));
  });

  it("gives another organisation nothing", async () => {
    expect((await download(outsider)).status).toBe(404);
  });
});
