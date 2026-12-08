// Part 40: report builder (RPT-05). Saved definitions (private or shared), run as the caller (RLS), preview and Excel,
// audited exports, soft removal.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as reports from "@/app/api/v1/custom-reports/route";
import * as report from "@/app/api/v1/custom-reports/[reportId]/route";
import * as remove from "@/app/api/v1/custom-reports/[reportId]/remove/route";
import * as run from "@/app/api/v1/studies/[studyId]/custom-report/route";
import { Fixtures, admin, apiRequest, call, type TestUser } from "./fixtures";

const fx = new Fixtures();
let org: string, otherOrg: string;
let lead: TestUser, cra: TestUser, outsider: TestUser;
let study: { id: string; code: string };
const definition = { source: "documents", columns: ["title", "status"], filters: [{ field: "status", op: "is", value: "Approved" }], sort: { field: "title", dir: "asc" } };

beforeAll(async () => {
  org = await fx.org("p40");
  otherOrg = await fx.org("p40-other");
  lead = await fx.user("p40-lead", { orgId: org, role: "TMF Lead" });
  cra = await fx.user("p40-cra", { orgId: org, role: "CRA" });
  outsider = await fx.user("p40-out", { orgId: otherOrg, role: "TMF Lead" });
  study = await fx.study(org, "p40");
  await fx.member(org, study.code, lead, "TMF Lead");
  await fx.member(org, study.code, cra, "CRA");
  for (const [title, status] of [["Protocol", "Approved"], ["Monitoring report", "Approved"], ["Draft CV", "Draft"]]) {
    await fx.document({ orgId: org, userId: lead.id, studyId: study.code, title });
    if (status === "Approved") {
      const { error } = await admin().from("documents").update({ status: "Approved" }).eq("org_id", org).eq("artifact_name", title);
      if (error) {
        // The workflow guard refuses direct status changes; seed approved rows through a fresh insert instead.
        await admin().from("documents").insert([{ org_id: org, user_id: lead.id, study_id: study.code, artifact_name: title, status: "Approved", approved_at: new Date().toISOString() }]);
      }
    }
  }
});

afterAll(async () => {
  await admin().from("custom_reports").delete().in("org_id", [org, otherOrg]);
  await admin().from("documents").delete().eq("org_id", org);
  await fx.cleanup();
});

describe("running a report", () => {
  it("previews rows the caller can read, filtered and sorted", async () => {
    const r = await call(run.POST, { token: cra.token, method: "POST", params: { studyId: study.id }, body: { definition } });
    expect(r.status).toBe(200);
    expect(r.body.columns).toEqual(["Title", "Status"]);
    const titles = r.body.rows.map((x: string[]) => x[0]);
    expect(titles).toContain("Protocol");
    expect(titles).not.toContain("Draft CV");
    expect([...titles].sort()).toEqual(titles);
  });

  it("counts by a field", async () => {
    const r = await call(run.POST, { token: cra.token, method: "POST", params: { studyId: study.id },
      body: { definition: { source: "documents", columns: ["title"], group_by: "status" } } });
    expect(r.body.grouped).toBe(true);
    expect(r.body.columns).toEqual(["Status", "Count"]);
    expect(r.body.rows.find((x: [string, number]) => x[0] === "Draft")?.[1]).toBeGreaterThanOrEqual(1);
  });

  it("refuses fields outside the list", async () => {
    const r = await call(run.POST, { token: cra.token, method: "POST", params: { studyId: study.id },
      body: { definition: { source: "documents", columns: ["file_path"] } } });
    expect(r.status).toBe(400);
  });

  it("another organisation cannot run it on this study", async () => {
    const r = await call(run.POST, { token: outsider.token, method: "POST", params: { studyId: study.id }, body: { definition } });
    expect(r.status).toBe(404);
  });

  it("exports Excel and audits the export", async () => {
    const res = await run.POST(apiRequest("/x", { method: "POST", token: cra.token, headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Approved docs", definition, format: "xlsx" }) }), { params: Promise.resolve({ studyId: study.id }) });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("spreadsheetml");
    expect((await res.arrayBuffer()).byteLength).toBeGreaterThan(1000);
    const { data } = await admin().from("audit_trail").select("action, new_value").eq("user_id", cra.id).eq("action", "Custom report generated");
    expect(data?.[0]?.new_value).toMatch(/^Approved docs \(\d+ rows\)$/);
  });
});

describe("saved reports", () => {
  let mineId: string, sharedId: string;

  it("anyone with document access saves a private report; only quality leads share", async () => {
    const mine = await call(reports.POST, { token: cra.token, method: "POST", body: { name: "My approved", definition, reason: "Weekly check" } });
    expect(mine.status).toBe(201);
    expect(mine.body).toMatchObject({ shared: false, mine: true });
    mineId = mine.body.id;
    const share = await call(reports.POST, { token: cra.token, method: "POST", body: { name: "Team", shared: true, definition, reason: "x share" } });
    expect(share.status).toBe(403);
    const shared = await call(reports.POST, { token: lead.token, method: "POST", body: { name: "Team approved", shared: true, definition, reason: "For the team" } });
    expect(shared.status).toBe(201);
    sharedId = shared.body.id;
  });

  it("private reports stay private; shared ones are seen across the organisation only", async () => {
    const leadList = (await call(reports.GET, { token: lead.token })).body.data.map((r: { id: string }) => r.id);
    expect(leadList).toContain(sharedId);
    expect(leadList).not.toContain(mineId);
    const craList = (await call(reports.GET, { token: cra.token })).body.data;
    expect(craList.map((r: { id: string }) => r.id).sort()).toEqual([mineId, sharedId].sort());
    expect((await call(reports.GET, { token: outsider.token })).body.data).toEqual([]);
  });

  it("the owner edits their report with a version check; a CRA cannot change a shared one", async () => {
    const r = await call(report.PATCH, { token: cra.token, method: "PATCH", params: { reportId: mineId }, body: { row_version: 1, reason: "Rename", name: "My approved docs" } });
    expect(r.status).toBe(200);
    expect(r.body.name).toBe("My approved docs");
    expect((await call(report.PATCH, { token: cra.token, method: "PATCH", params: { reportId: mineId }, body: { row_version: 1, reason: "Again", name: "x" } })).status).toBe(409);
    expect((await call(report.PATCH, { token: cra.token, method: "PATCH", params: { reportId: sharedId }, body: { row_version: 1, reason: "Mine now", name: "x" } })).status).toBe(403);
    const direct = await cra.db.from("custom_reports").update({ name: "x" }).eq("id", sharedId).select("id");
    expect(direct.data ?? []).toEqual([]);
  });

  it("removal is soft and audited; reports cannot be deleted", async () => {
    await cra.db.from("custom_reports").delete().eq("id", mineId);
    expect((await admin().from("custom_reports").select("id").eq("id", mineId)).data?.length).toBe(1);
    const r = await call(remove.POST, { token: cra.token, method: "POST", params: { reportId: mineId }, body: { reason: "No longer needed" } });
    expect(r.status).toBe(200);
    const { data } = await admin().from("custom_reports").select("removed_at, change_reason").eq("id", mineId).single();
    expect(data?.removed_at).not.toBeNull();
    expect(data?.change_reason).toBe("No longer needed");
    expect((await call(reports.GET, { token: cra.token })).body.data.map((x: { id: string }) => x.id)).not.toContain(mineId);
  });
});
