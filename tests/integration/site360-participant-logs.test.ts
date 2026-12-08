// Part 65c (docs/part65-plan.md): screening log and enrolment log (DEV only). Outcomes and dates come from the
// participant, their consents and the audit trail; only site staff of the site's organisation may read them (a CRA on
// the study and another organisation are refused); CSV guards spreadsheet formulas; every print and export is audited
// with its row count and SHA-256 in the hash-chained trail.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, apiRequest, call, type TestUser } from "./fixtures";
import * as indexRoute from "@/app/api/v1/isf/index/route";
import * as uploads from "@/app/api/v1/isf/uploads/route";
import * as records from "@/app/api/v1/isf/records/route";
import * as addParticipant from "@/app/api/v1/site360/participants/route";
import * as withdraw from "@/app/api/v1/site360/participants/withdraw/route";
import * as logs from "@/app/api/v1/site360/participant-logs/route";
import { POST as setStatus } from "@/app/api/v1/site360/participants/status/route";

const fx = new Fixtures();
const BUCKET = "isf-documents";
let org: string;
let otherOrg: string;
let siteId: string;
let study: { id: string; code: string };
let coordinator: TestUser;
let cra: TestUser;
let outsider: TestUser;
let icf: string;
const ids: Record<string, string> = {};
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

const get = (u: TestUser, log: string, format: string) =>
  logs.GET(apiRequest(`/api/v1/site360/participant-logs?site_id=${siteId}&study_id=${study.id}&log=${log}&format=${format}`, { token: u.token }));
const add = async (code: string, name: string) => {
  const r = await call(addParticipant.POST, { token: coordinator.token, method: "POST", body: { site_id: siteId, study_id: study.id,
    participant_code: `${code}-${fx.runId}`, full_name: name, email: `l65-${code.toLowerCase()}-${fx.runId}@example.test`,
    consent: { form_id: icf, signed_on: daysAgo(3), consent_by: "Casey Coord" } } });
  expect(r.status).toBe(201);
  ids[code] = r.body.id;
  return r.body.id as string;
};
const status = (id: string, s: string, reason: string) => call(setStatus, { token: coordinator.token, method: "POST", body: { participant_id: id, status: s, reason } });

beforeAll(async () => {
  org = await fx.org("l65", "Site");
  otherOrg = await fx.org("l65-other", "Site");
  coordinator = await fx.user("l65-coord", { orgId: org, role: "Site Coordinator" });
  cra = await fx.user("l65-cra", { orgId: org, role: "CRA" });
  outsider = await fx.user("l65-out", { orgId: otherOrg, role: "Site Coordinator" });
  study = await fx.study(org, "L65");
  await fx.member(org, study.id, cra, "CRA");
  const { data, error } = await admin().from("sites").insert([{ org_id: org, site_name: `test-${fx.runId}`, site_code: "L65" }]).select("id").single();
  if (error) throw error;
  siteId = data.id;
  const link = await admin().from("site_studies").insert([{ site_id: siteId, study_id: study.id, org_id: org, status: "Active" }]);
  if (link.error) throw link.error;
  const indexId = (await call(indexRoute.POST, { token: coordinator.token, method: "POST", body: { site_id: siteId, study_id: study.id } })).body.index_id;
  const { data: item } = await admin().from("isf_index_items").select("id").eq("index_id", indexId).eq("subartifact_code", "ISF_03.03.01-01").single();
  const staging = `${siteId}/staging/${coordinator.id}/${fx.runId}/icf.txt`;
  const up = await coordinator.db.storage.from(BUCKET).upload(staging, new Blob(["ICF"], { type: "text/plain" }));
  if (up.error) throw up.error;
  const receipt = (await call(uploads.POST, { token: coordinator.token, method: "POST", body: { site_id: siteId, study_id: study.id, staging_path: staging, file_name: "icf.txt" } })).body.receipt_id;
  icf = (await call(records.POST, { token: coordinator.token, method: "POST", body: { item_id: item!.id, receipt_id: receipt, title: "ICF" } })).body.record_id;
  await admin().from("isf_documents").update({ status: "Approved", version: "1.0" }).eq("id", icf);

  const a = await add("A", "=HYPERLINK(\"x\")");
  expect((await status(a, "enrolled", "Eligible, PI confirmed")).status).toBe(200);
  const b = await add("B", "Blake Fail");
  expect((await status(b, "screen_failed", "HbA1c above the limit")).status).toBe(200);
  await add("C", "Casey Screening");
  const d = await add("D", "Dana Left");
  expect((await call(withdraw.POST, { token: coordinator.token, method: "POST", body: { participant_id: d, type: "consent_withdrawn", reason: "Changed mind before visit 1" } })).status).toBe(200);
});
afterAll(async () => {
  const { data } = await admin().from("isf_upload_receipts").select("path").eq("site_id", siteId);
  await admin().storage.from(BUCKET).remove((data ?? []).map((r) => r.path));
  await fx.cleanup();
});

describe("Participant logs", () => {
  it("screening log: everyone, with outcome, date and reason", async () => {
    const res = await get(coordinator, "screening", "print");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.rows).toHaveLength(4);
    const by = Object.fromEntries((body.rows as Record<string, string>[]).map((r) => [r["Participant code"].split("-")[0], r]));
    expect(by.A).toMatchObject({ Outcome: "Enrolled", "Consent signed": daysAgo(3) });
    expect(by.B).toMatchObject({ Outcome: "Screen failed", "Reason (screen failure or withdrawal)": "HbA1c above the limit" });
    expect(by.B["Outcome date"]).toBeTruthy();
    expect(by.C).toMatchObject({ Outcome: "In screening", "Outcome date": "" });
    expect(by.D).toMatchObject({ Outcome: "Withdrew before enrolment", "Reason (screen failure or withdrawal)": "Changed mind before visit 1" });
  });

  it("enrolment log: only the enrolled, as CSV with the formula guard, and the export is audited with its SHA-256", async () => {
    const res = await get(coordinator, "enrolment", "csv");
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/csv");
    const text = await res.text();
    const lines = text.replace(/^﻿/, "").trim().split("\r\n");
    expect(lines[0]).toBe("Participant code,Name,Consent signed,Enrolled,Current status");
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain(`A-${fx.runId}`);
    expect(lines[1]).toContain("\"'=HYPERLINK(\"\"x\"\")\"");
    const { data: audit } = await admin().from("p360_audit_trail").select("action, actor_id, site_id, detail").eq("study_id", study.id).like("action", "%log%").order("created_at");
    expect(audit!.map((a) => a.action)).toEqual(["Screening log printed", "Enrolment log exported"]);
    expect(audit![1]).toMatchObject({ actor_id: coordinator.id, site_id: siteId, detail: { rows: 1, format: "csv", sha256: res.headers.get("X-Content-SHA256") } });
  });

  it("a CRA on the study and another organisation are refused, and nothing is audited for them", async () => {
    for (const u of [cra, outsider]) {
      const res = await get(u, "screening", "csv");
      expect(res.status).toBe(403);
    }
    const { count } = await admin().from("p360_audit_trail").select("id", { count: "exact", head: true }).eq("study_id", study.id).like("action", "%log%");
    expect(count).toBe(2);
  });

  it("bad parameters are refused", async () => {
    expect((await get(coordinator, "everything", "csv")).status).toBe(400);
  });

  it("the organisation's audit chain is intact", async () => {
    const { data, error } = await admin().rpc("verify_p360_audit_chain", { p_org_id: org });
    expect(error).toBeNull();
    expect((data ?? []).every((x: { is_valid: boolean }) => x.is_valid)).toBe(true);
  });
});
