// Part 69d: Site360 tasks assigned to study team members (DEV only). The assignee must be an active member of the
// study team at the caller's site; the name comes from their account; tasks are completed or cancelled (with a
// reason), never deleted; every change is audited; read-only roles and other organisations are refused.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, apiRequest, call, type TestUser } from "./fixtures";
import * as tasks from "@/app/api/v1/site360/tasks/route";

const fx = new Fixtures();
let org: string, otherOrg: string, siteId: string, otherSiteId: string;
let study: { id: string; code: string }, otherStudy: { id: string; code: string };
let coordinator: TestUser, member: TestUser, notOnTeam: TestUser, ended: TestUser, auditor: TestUser, outsider: TestUser;
let pA: string, taskId: string;

const list = (u: TestUser, s = study.id) => tasks.GET(apiRequest(`/api/v1/site360/tasks?study=${s}`, { token: u.token })).then(async (r) => ({ status: r.status, body: await r.json() }));
const create = (u: TestUser, body: Record<string, unknown>) => call(tasks.POST, { token: u.token, method: "POST", body: { study: study.id, priority: "Medium", ...body } });
const patch = (u: TestUser, body: Record<string, unknown>) => call(tasks.PATCH, { token: u.token, method: "PATCH", body });
const rv = async () => (await admin().from("site_tasks").select("row_version").eq("id", taskId).single()).data!.row_version as number;

beforeAll(async () => {
  org = await fx.org("p69d-site", "Site");
  otherOrg = await fx.org("p69d-other", "Site");
  coordinator = await fx.user("p69d-coord", { orgId: org, role: "Site Coordinator" });
  member = await fx.user("p69d-member", { orgId: org, role: "Investigator" });
  notOnTeam = await fx.user("p69d-noteam", { orgId: org, role: "Site Coordinator" });
  ended = await fx.user("p69d-ended", { orgId: org, role: "Regulatory" });
  auditor = await fx.user("p69d-aud", { orgId: org, role: "Auditor" });
  outsider = await fx.user("p69d-out", { orgId: otherOrg, role: "Site Coordinator" });
  study = await fx.study(org, "p69d");
  otherStudy = await fx.study(otherOrg, "p69do");
  const db = admin();
  await db.from("user_roles").update({ full_name: "Dr Morgan Member" }).eq("user_id", member.id);
  siteId = (await db.from("sites").insert([{ org_id: org, site_name: `p69d-${fx.runId}` }]).select("id").single()).data!.id;
  otherSiteId = (await db.from("sites").insert([{ org_id: otherOrg, site_name: `p69do-${fx.runId}` }]).select("id").single()).data!.id;
  await db.from("site_studies").insert([
    { org_id: org, site_id: siteId, study_id: study.id, status: "Active" },
    { org_id: otherOrg, site_id: otherSiteId, study_id: otherStudy.id, status: "Active" }]);
  await db.from("study_members").insert([
    { org_id: org, study_id: study.id, user_id: coordinator.id, email: coordinator.email, full_name: "Coord", role: "Site Coordinator", is_active: true },
    { org_id: org, study_id: study.id, user_id: member.id, email: member.email, full_name: "Typed Name", role: "Sub-Investigator", is_active: true },
    { org_id: org, study_id: study.id, user_id: ended.id, email: ended.email, full_name: "Ended", role: "Regulatory", is_active: false, deactivated_at: new Date().toISOString() },
    { org_id: otherOrg, study_id: otherStudy.id, user_id: outsider.id, email: outsider.email, full_name: "Outsider", role: "Site Coordinator", is_active: true }]);
  pA = (await db.from("participants").insert([{ org_id: org, site_id: siteId, study_id: study.id, participant_code: `T-${fx.runId}`, status: "active" }]).select("id").single()).data!.id;
});

afterAll(async () => {
  const db = admin();
  await db.from("site_tasks").delete().in("study_id", [study.id, otherStudy.id]);
  await db.from("participants").delete().eq("study_id", study.id);
  await db.from("study_members").delete().in("study_id", [study.id, otherStudy.id]);
  await db.from("site_studies").delete().in("site_id", [siteId, otherSiteId]);
  await db.from("sites").delete().in("id", [siteId, otherSiteId]);
  await fx.cleanup();
});

describe("assigning", () => {
  it("lists only active team members to pick from", async () => {
    const r = await list(coordinator);
    expect(r.status).toBe(200);
    expect(r.body.team.map((m: { user_id: string }) => m.user_id).sort()).toEqual([coordinator.id, member.id].sort());
    expect(r.body.can.write).toBe(true);
  });

  it("assigns to a team member; the name comes from their account; the participant is linked", async () => {
    const r = await create(coordinator, { title: "Order lab kits for C3D1", assigned_to: member.id, participant_id: pA, occurrence_key: "C3.d1", due_date: "2030-01-15", assigned_to_name: "x" });
    expect(r.status).toBe(400); // the browser can't send a name
    const ok = await create(coordinator, { title: "Order lab kits for C3D1", assigned_to: member.id, participant_id: pA, occurrence_key: "C3.d1", due_date: "2030-01-15" });
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({ assigned_to: member.id, assigned_to_name: "Dr Morgan Member", status: "Open", participant_id: pA, occurrence_key: "C3.d1", created_by: coordinator.id });
    taskId = ok.body.id;
  });

  it("refuses someone not on the team, an ended member and a person from another organisation (T-12)", async () => {
    expect((await create(coordinator, { title: "Not on team", assigned_to: notOnTeam.id })).status).toBe(400);
    expect((await create(coordinator, { title: "Ended member", assigned_to: ended.id })).status).toBe(400);
    expect((await create(coordinator, { title: "Outsider", assigned_to: outsider.id })).status).toBe(400);
  });

  it("refuses read-only roles, other organisations, and direct writes", async () => {
    expect((await create(auditor, { title: "Auditor task" })).status).toBe(403);
    expect((await list(outsider)).status).toBe(404);
    expect((await patch(outsider, { action: "status", id: taskId, row_version: await rv(), status: "Completed" })).status).toBe(404);
    const del = await coordinator.db.from("site_tasks").delete().eq("id", taskId).select();
    expect(del.error !== null || (del.data ?? []).length === 0).toBe(true);
    const upd = await coordinator.db.from("site_tasks").update({ assigned_to: notOnTeam.id }).eq("id", taskId).select();
    expect(upd.error !== null || (upd.data ?? []).length === 0).toBe(true);
    expect((await admin().from("site_tasks").select("assigned_to").eq("id", taskId).single()).data!.assigned_to).toBe(member.id);
  });
});

describe("changing", () => {
  it("reassigns with the current version only", async () => {
    const stale = await patch(coordinator, { action: "edit", id: taskId, row_version: 99, study: study.id, title: "Order lab kits for C3D1", priority: "High", assigned_to: coordinator.id });
    expect(stale.status).toBe(409);
    const ok = await patch(coordinator, { action: "edit", id: taskId, row_version: await rv(), study: study.id, title: "Order lab kits for C3D1", priority: "High", assigned_to: coordinator.id, reason: "Morgan is away" });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ assigned_to: coordinator.id, priority: "High", row_version: 2 });
  });

  it("completes and reopens; cancelling needs a reason and is final", async () => {
    expect((await patch(coordinator, { action: "status", id: taskId, row_version: await rv(), status: "Completed" })).status).toBe(200);
    expect((await patch(coordinator, { action: "status", id: taskId, row_version: await rv(), status: "Open" })).status).toBe(200);
    expect((await patch(coordinator, { action: "status", id: taskId, row_version: await rv(), status: "Cancelled" })).status).toBe(400);
    const c = await patch(coordinator, { action: "status", id: taskId, row_version: await rv(), status: "Cancelled", reason: "Visit moved to next cycle" });
    expect(c.status).toBe(200);
    expect(c.body).toMatchObject({ status: "Cancelled", cancel_reason: "Visit moved to next cycle", cancelled_by: coordinator.id });
    expect((await patch(coordinator, { action: "status", id: taskId, row_version: await rv(), status: "Open" })).status).toBe(409);
    expect((await admin().from("site_tasks").select("id").eq("id", taskId)).data!.length).toBe(1);
  });

  it("every change is in the Site360 audit trail", async () => {
    const { data } = await admin().from("site360_audit_trail").select("action, actor_id").eq("entity_id", taskId).order("created_at");
    expect(data!.map((a) => a.action)).toEqual(["Task created", "Task reassigned", "Task completed", "Task reopened", "Task cancelled"]);
    expect(data!.every((a) => a.actor_id === coordinator.id)).toBe(true);
  });
});
