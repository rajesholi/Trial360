// Part 62b: Site360 monitoring visits and action items (DEV only). Visits and items are written only through
// /api/v1/site360/monitoring; a booked visit's date change needs a reason; completing needs the actual date and the
// findings; the report needs the follow-up letter date; cancelling needs a reason; items go to a study team member,
// close with a resolution and reopen with a reason; nothing is deleted; every change is audited; read-only roles and
// other organisations are refused.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, apiRequest, call, type TestUser } from "./fixtures";
import * as mon from "@/app/api/v1/site360/monitoring/route";

const fx = new Fixtures();
let org: string, otherOrg: string, siteId: string, otherSiteId: string;
let study: { id: string; code: string }, otherStudy: { id: string; code: string };
let coordinator: TestUser, member: TestUser, notOnTeam: TestUser, auditor: TestUser, outsider: TestUser;
let visitId: string, cancelId: string, itemId: string;
const day = (offset: number) => new Date(Date.now() + offset * 86400_000).toISOString().slice(0, 10);

const post = (u: TestUser, body: Record<string, unknown>) => call(mon.POST, { token: u.token, method: "POST", body });
const patch = (u: TestUser, body: Record<string, unknown>) => call(mon.PATCH, { token: u.token, method: "PATCH", body });
const visit = async (id: string) => (await admin().from("monitoring_visits").select("*").eq("id", id).single()).data!;
const item = async (id: string) => (await admin().from("monitoring_action_items").select("*").eq("id", id).single()).data!;
const schedule = (u: TestUser, extra: Record<string, unknown> = {}) => post(u, { kind: "visit", study: study.id, visit_type: "Interim monitoring",
  scheduled_date: day(7), cra_name: "Jordan CRA", cra_email: "Jordan.CRA@cro.example", ...extra });

beforeAll(async () => {
  org = await fx.org("p62b-site", "Site");
  otherOrg = await fx.org("p62b-other", "Site");
  coordinator = await fx.user("p62b-coord", { orgId: org, role: "Site Coordinator" });
  member = await fx.user("p62b-member", { orgId: org, role: "Investigator" });
  notOnTeam = await fx.user("p62b-noteam", { orgId: org, role: "Regulatory" });
  auditor = await fx.user("p62b-aud", { orgId: org, role: "Auditor" });
  outsider = await fx.user("p62b-out", { orgId: otherOrg, role: "Site Coordinator" });
  study = await fx.study(org, "p62b");
  otherStudy = await fx.study(otherOrg, "p62bo");
  const db = admin();
  await db.from("user_roles").update({ full_name: "Dr Morgan Member" }).eq("user_id", member.id);
  siteId = (await db.from("sites").insert([{ org_id: org, site_name: `p62b-${fx.runId}` }]).select("id").single()).data!.id;
  otherSiteId = (await db.from("sites").insert([{ org_id: otherOrg, site_name: `p62bo-${fx.runId}` }]).select("id").single()).data!.id;
  await db.from("site_studies").insert([
    { org_id: org, site_id: siteId, study_id: study.id, status: "Active" },
    { org_id: otherOrg, site_id: otherSiteId, study_id: otherStudy.id, status: "Active" }]);
  await db.from("study_members").insert([
    { org_id: org, study_id: study.id, user_id: coordinator.id, email: coordinator.email, full_name: "Coord", role: "Site Coordinator", is_active: true },
    { org_id: org, study_id: study.id, user_id: member.id, email: member.email, full_name: "Typed", role: "Sub-Investigator", is_active: true }]);
});

afterAll(async () => {
  const db = admin();
  await db.from("monitoring_action_items").delete().in("study_id", [study.id, otherStudy.id]);
  await db.from("monitoring_visits").delete().in("study_id", [study.id, otherStudy.id]);
  await db.from("study_members").delete().in("study_id", [study.id, otherStudy.id]);
  await db.from("site_studies").delete().in("site_id", [siteId, otherSiteId]);
  await db.from("sites").delete().in("id", [siteId, otherSiteId]);
  await fx.cleanup();
});

describe("visits", () => {
  it("schedules a visit; who and when come from the server; the CRA email is checked", async () => {
    expect((await schedule(coordinator, { cra_email: "not an email" })).status).toBe(400);
    expect((await schedule(coordinator, { created_by: auditor.id })).status).toBe(400);
    const r = await schedule(coordinator);
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ status: "Scheduled", visit_type: "Interim monitoring", cra_email: "jordan.cra@cro.example", created_by: coordinator.id, row_version: 1 });
    visitId = r.body.id;
    cancelId = (await schedule(coordinator, { visit_type: "Remote monitoring", scheduled_date: day(30) })).body.id;
  });

  it("refuses read-only roles, other organisations and direct writes", async () => {
    expect((await schedule(auditor)).status).toBe(403);
    expect((await call(mon.POST, { token: outsider.token, method: "POST", body: { kind: "visit", study: study.id, visit_type: "Close-out", scheduled_date: day(1) } })).status).toBe(404);
    expect((await mon.GET(apiRequest(`/api/v1/site360/monitoring?study=${study.id}`, { token: outsider.token }))).status).toBe(404);
    const ins = await coordinator.db.from("monitoring_visits").insert([{ org_id: org, site_id: siteId, study_id: study.id, visit_type: "Close-out", status: "Completed" }]);
    expect(ins.error).not.toBeNull();
    const upd = await coordinator.db.from("monitoring_visits").update({ status: "Completed" }).eq("id", visitId).select();
    expect(upd.error !== null || (upd.data ?? []).length === 0).toBe(true);
    expect((await visit(visitId)).status).toBe("Scheduled");
  });

  it("a date change needs a reason and the current version; confirm, then complete with findings", async () => {
    const base = { action: "edit_visit", id: visitId, study: study.id, visit_type: "Interim monitoring", scheduled_date: day(-1), cra_name: "Jordan CRA", cra_email: "jordan.cra@cro.example" };
    expect((await patch(coordinator, { ...base, row_version: 1 })).status).toBe(400);
    expect((await patch(coordinator, { ...base, row_version: 9, reason: "CRA moved it" })).status).toBe(409);
    expect((await patch(coordinator, { ...base, row_version: 1, reason: "CRA moved it" })).body).toMatchObject({ scheduled_date: day(-1), row_version: 2 });
    expect((await patch(coordinator, { action: "visit_status", id: visitId, row_version: 2, status: "Report Finalized", date: day(0) })).status).toBe(409);
    expect((await patch(coordinator, { action: "visit_status", id: visitId, row_version: 2, status: "Confirmed" })).body.status).toBe("Confirmed");
    expect((await patch(coordinator, { action: "visit_status", id: visitId, row_version: 3, status: "Completed", date: day(1), text: "Two queries" })).status).toBe(400);
    expect((await patch(coordinator, { action: "visit_status", id: visitId, row_version: 3, status: "Completed", date: day(-1), text: "" })).status).toBe(400);
    const c = await patch(coordinator, { action: "visit_status", id: visitId, row_version: 3, status: "Completed", date: day(-1), text: "Two consent queries; ISF missing one CV" });
    expect(c.body).toMatchObject({ status: "Completed", actual_date: day(-1), findings: "Two consent queries; ISF missing one CV", completed_by_email: coordinator.email });
  });

  it("cancelling needs a reason; a cancelled visit takes no items and can't be edited", async () => {
    expect((await patch(coordinator, { action: "visit_status", id: cancelId, row_version: 1, status: "Cancelled", text: "" })).status).toBe(400);
    expect((await patch(coordinator, { action: "visit_status", id: cancelId, row_version: 1, status: "Cancelled", text: "Sponsor paused the study" })).body).toMatchObject({ status: "Cancelled", cancel_reason: "Sponsor paused the study", cancelled_by: coordinator.id });
    expect((await post(coordinator, { kind: "item", visit_id: cancelId, description: "Follow up", priority: "Low" })).status).toBe(409);
    expect((await patch(coordinator, { action: "edit_visit", id: cancelId, row_version: 2, study: study.id, visit_type: "Remote monitoring", scheduled_date: day(30), reason: "x y z" })).status).toBe(409);
  });
});

describe("action items", () => {
  it("adds an item for a team member (name from their account); refuses someone not on the team", async () => {
    expect((await post(coordinator, { kind: "item", visit_id: visitId, description: "File the missing CV", priority: "High", assigned_to: notOnTeam.id })).status).toBe(400);
    const r = await post(coordinator, { kind: "item", visit_id: visitId, description: "File the missing CV", priority: "High", due_date: day(-1), assigned_to: member.id });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ status: "Open", assigned_to: member.id, assigned_to_name: "Dr Morgan Member", created_by: coordinator.id, study_id: study.id });
    itemId = r.body.id;
    const g = await (await mon.GET(apiRequest(`/api/v1/site360/monitoring?study=${study.id}`, { token: auditor.token }))).json();
    expect(g.items.map((i: { id: string }) => i.id)).toEqual([itemId]);
    expect(g.team.map((m: { user_id: string }) => m.user_id).sort()).toEqual([coordinator.id, member.id].sort());
    expect(g.can.write).toBe(false);
  });

  it("edits need a reason; closing needs a resolution; reopening a reason; nothing is deleted", async () => {
    expect((await patch(coordinator, { action: "edit_item", id: itemId, row_version: 1, description: "File the CV", priority: "Medium", reason: "" })).status).toBe(400);
    expect((await patch(coordinator, { action: "edit_item", id: itemId, row_version: 1, description: "File the CV", priority: "Medium", due_date: day(3), assigned_to: member.id, reason: "New due date agreed with the CRA" })).body).toMatchObject({ priority: "Medium", due_date: day(3), row_version: 2 });
    const c = await patch(coordinator, { action: "item_status", id: itemId, row_version: 2, status: "Closed", text: "CV filed in the ISF" });
    expect(c.body).toMatchObject({ status: "Closed", resolution: "CV filed in the ISF", resolved_by: coordinator.id });
    expect(c.body.resolved_at).not.toBeNull();
    expect((await patch(coordinator, { action: "edit_item", id: itemId, row_version: 3, description: "x y z", priority: "Low", reason: "x y z" })).status).toBe(409);
    const re = await patch(coordinator, { action: "item_status", id: itemId, row_version: 3, status: "Open", text: "CRA says the CV is unsigned" });
    expect(re.body).toMatchObject({ status: "Open", resolution: null, resolved_at: null });
    const del = await coordinator.db.from("monitoring_action_items").delete().eq("id", itemId).select();
    expect(del.error !== null || (del.data ?? []).length === 0).toBe(true);
    expect((await item(itemId)).status).toBe("Open");
  });

  it("the report is finalised with the letter date; every change is audited", async () => {
    const v = await visit(visitId);
    expect((await patch(coordinator, { action: "visit_status", id: visitId, row_version: v.row_version, status: "Report Finalized", date: day(-3) })).status).toBe(400);
    const f = await patch(coordinator, { action: "visit_status", id: visitId, row_version: v.row_version, status: "Report Finalized", date: day(0), text: "Letter ref ML-12" });
    expect(f.body).toMatchObject({ status: "Report Finalized", letter_received_on: day(0) });
    const va = (await admin().from("site360_audit_trail").select("action, actor_id").eq("entity_id", visitId).order("created_at")).data!;
    expect(va.map((a) => a.action)).toEqual(["Monitoring visit scheduled", "Monitoring visit rescheduled", "Monitoring visit confirmed", "Monitoring visit completed", "Monitoring report finalised"]);
    expect(va.every((a) => a.actor_id === coordinator.id)).toBe(true);
    const ia = (await admin().from("site360_audit_trail").select("action").eq("entity_id", itemId).order("created_at")).data!.map((a) => a.action);
    expect(ia).toEqual(["Monitoring action item added", "Monitoring action item edited", "Monitoring action item closed", "Monitoring action item reopened"]);
  });
});
