// Fix 22 (rule 10): Site360 safety (AE) reports and site tasks take dates, times and the acting user from the
// server. A signed-in coordinator sends made-up values; the database ignores them. DEV only.
// Part 69d: tasks, and Part 62c: AEs, are written only through their APIs now; direct writes from the browser are refused.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, call, type TestUser } from "./fixtures";
import * as tasksRoute from "@/app/api/v1/site360/tasks/route";
import * as safetyRoute from "@/app/api/v1/site360/safety/route";

const fx = new Fixtures();
let org: string;
let siteId: string;
let study: { id: string; code: string };
let coordinator: TestUser;
let participantId: string;
const fakeUser = "00000000-0000-4000-8000-000000000001";
const past = "2001-01-01T00:00:00+00:00";
const today = () => new Date().toISOString().slice(0, 10);
const recent = (t: string | null) => !!t && Math.abs(Date.now() - new Date(t).getTime()) < 120_000;
const aeIds: string[] = [];
const taskIds: string[] = [];

beforeAll(async () => {
  org = await fx.org("f22-site", "Site");
  coordinator = await fx.user("f22-coord", { orgId: org, role: "Site Coordinator" });
  study = await fx.study(org, "f22");
  const { data, error } = await admin().from("sites").insert([{ org_id: org, site_name: `test-${fx.runId}` }]).select("id").single();
  if (error) throw error;
  siteId = data.id;
  await admin().from("site_studies").insert([{ org_id: org, site_id: siteId, study_id: study.id, status: "Active" }]);
  participantId = (await admin().from("participants").insert([{ org_id: org, site_id: siteId, study_id: study.id, participant_code: `F22-${fx.runId}`, status: "active" }]).select("id").single()).data!.id;
});
afterAll(async () => {
  const db = admin();
  if (aeIds.length) await db.from("ae_reports").delete().in("id", aeIds);
  if (taskIds.length) await db.from("site_tasks").delete().in("id", taskIds);
  await db.from("participants").delete().eq("study_id", study.id);
  await db.from("site_studies").delete().eq("site_id", siteId);
  await db.from("sites").delete().eq("id", siteId);
  await fx.cleanup();
});

// Part 62c: AEs are written only through /api/v1/site360/safety now; direct writes from the browser are refused.
describe("ae_reports", () => {
  let id: string;
  const read = async () => (await admin().from("ae_reports").select("*").eq("id", id).single()).data!;
  const body = { study: "", participant_id: "", description: "Headache", severity: "Mild", relatedness: "Possible" };

  it("the browser can't write AEs directly any more", async () => {
    const { error } = await coordinator.db.from("ae_reports").insert([{ org_id: org, site_id: siteId, study_id: study.id,
      description: "Headache", severity: "Mild", status: "Open", report_date: "2001-01-01", reported_by: fakeUser, created_at: past }]);
    expect(error).not.toBeNull();
  });

  it("insert: report date, reporter and times come from the server; made-up fields are refused", async () => {
    const b = { ...body, study: study.id, participant_id: participantId };
    expect((await call(safetyRoute.POST, { token: coordinator.token, method: "POST", body: { ...b, report_date: "2001-01-01", reported_by: fakeUser } })).status).toBe(400);
    const r = await call(safetyRoute.POST, { token: coordinator.token, method: "POST", body: b });
    expect(r.status).toBe(201);
    id = r.body.id; aeIds.push(id);
    const a = await read();
    expect(a.report_date).toBe(today());
    expect(a.reported_by).toBe(coordinator.id);
    expect(recent(a.created_at)).toBe(true);
    expect(a.resolved_date).toBeNull();
  });

  it("closing sets the resolved date from the server; reopening clears it", async () => {
    await call(safetyRoute.PATCH, { token: coordinator.token, method: "PATCH", body: { action: "edit", id, row_version: (await read()).row_version,
      ...body, study: study.id, participant_id: participantId, outcome: "Recovered", reason: "Outcome known" } });
    expect((await call(safetyRoute.PATCH, { token: coordinator.token, method: "PATCH", body: { action: "status", id, row_version: (await read()).row_version, status: "Closed", note: "Recovered" } })).status).toBe(200);
    const a = await read();
    expect(a.resolved_date).toBe(today());
    expect(a.report_date).toBe(today());
    expect(recent(a.updated_at)).toBe(true);
    await call(safetyRoute.PATCH, { token: coordinator.token, method: "PATCH", body: { action: "status", id, row_version: a.row_version, status: "Open", note: "More data" } });
    expect((await read()).resolved_date).toBeNull();
  });
});

describe("site_tasks", () => {
  let id: string;
  const read = async () => (await admin().from("site_tasks").select("*").eq("id", id).single()).data!;
  const setStatus = async (status: string) => call(tasksRoute.PATCH, { token: coordinator.token, method: "PATCH",
    body: { action: "status", id, row_version: (await read()).row_version, status } });

  it("the browser can't write tasks directly any more", async () => {
    const { error } = await coordinator.db.from("site_tasks").insert([{ org_id: org, site_id: siteId, study_id: study.id,
      title: "Call sponsor", status: "Open", created_by: fakeUser, created_at: past }]);
    expect(error).not.toBeNull();
  });

  it("insert: creator and times come from the server; made-up fields are refused", async () => {
    expect((await call(tasksRoute.POST, { token: coordinator.token, method: "POST",
      body: { study: study.id, title: "Call sponsor", priority: "Medium", created_by: fakeUser, created_at: past } })).status).toBe(400);
    const r0 = await call(tasksRoute.POST, { token: coordinator.token, method: "POST", body: { study: study.id, title: "Call sponsor", priority: "Medium" } });
    expect(r0.status).toBe(201);
    id = r0.body.id; taskIds.push(id);
    const r = await read();
    expect(r.created_by).toBe(coordinator.id);
    expect(recent(r.created_at)).toBe(true);
    expect(r.completed_at).toBeNull();
  });

  it("completing stamps the server time; reopening clears it", async () => {
    expect((await setStatus("Completed")).status).toBe(200);
    const r = await read();
    expect(recent(r.completed_at)).toBe(true);
    expect(r.created_by).toBe(coordinator.id);
    expect((await setStatus("Open")).status).toBe(200);
    expect((await read()).completed_at).toBeNull();
  });
});
