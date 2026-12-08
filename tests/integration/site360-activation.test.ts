// Part 70: Site Activation checklist (DEV only). Items are written only through /api/v1/site360/activation; the
// standard checklist goes onto an empty list only; done needs initials and stamps who and when; reopen, not applicable
// and restore need a reason; a done item or a new description needs a reason to edit; nothing is deleted; every change
// is audited; read-only roles and other organisations are refused.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, apiRequest, call, type TestUser } from "./fixtures";
import * as act from "@/app/api/v1/site360/activation/route";

const fx = new Fixtures();
let org: string, otherOrg: string, siteId: string, otherSiteId: string;
let study: { id: string; code: string }, otherStudy: { id: string; code: string };
let coordinator: TestUser, auditor: TestUser, outsider: TestUser;
let itemId: string;

const post = (u: TestUser, body: Record<string, unknown>) => call(act.POST, { token: u.token, method: "POST", body });
const patch = (u: TestUser, body: Record<string, unknown>) => call(act.PATCH, { token: u.token, method: "PATCH", body });
const list = async (u: TestUser, s = study.id) => act.GET(apiRequest(`/api/v1/site360/activation?study=${s}`, { token: u.token }));
const row = async (id: string) => (await admin().from("site_activation_items").select("*").eq("id", id).single()).data!;

beforeAll(async () => {
  org = await fx.org("p70-site", "Site");
  otherOrg = await fx.org("p70-other", "Site");
  coordinator = await fx.user("p70-coord", { orgId: org, role: "Site Coordinator" });
  auditor = await fx.user("p70-aud", { orgId: org, role: "Auditor" });
  outsider = await fx.user("p70-out", { orgId: otherOrg, role: "Site Coordinator" });
  study = await fx.study(org, "p70");
  otherStudy = await fx.study(otherOrg, "p70o");
  const db = admin();
  siteId = (await db.from("sites").insert([{ org_id: org, site_name: `p70-${fx.runId}` }]).select("id").single()).data!.id;
  otherSiteId = (await db.from("sites").insert([{ org_id: otherOrg, site_name: `p70o-${fx.runId}` }]).select("id").single()).data!.id;
  await db.from("site_studies").insert([
    { org_id: org, site_id: siteId, study_id: study.id, status: "Active" },
    { org_id: otherOrg, site_id: otherSiteId, study_id: otherStudy.id, status: "Active" }]);
});

afterAll(async () => {
  const db = admin();
  await db.from("site_activation_items").delete().in("study_id", [study.id, otherStudy.id]);
  await db.from("site_studies").delete().in("site_id", [siteId, otherSiteId]);
  await db.from("sites").delete().in("id", [siteId, otherSiteId]);
  await fx.cleanup();
});

describe("checklist", () => {
  it("adds the standard checklist once, in order; who and when from the server", async () => {
    expect((await post(auditor, { kind: "standard", study: study.id })).status).toBe(403);
    const r = await post(coordinator, { kind: "standard", study: study.id });
    expect(r.status).toBe(201);
    expect(r.body.added).toBe(11);
    expect((await post(coordinator, { kind: "standard", study: study.id })).status).toBe(409);
    const g = await (await list(auditor)).json();
    expect(g.items).toHaveLength(11);
    expect(g.items.map((i: { position: number }) => i.position)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(g.items[1]).toMatchObject({ item_name: "IRB/IEC Approval Letter", status: "Open", created_by: coordinator.id });
    expect(g.can.write).toBe(false);
  });

  it("adds one item at the end; refuses read-only roles, other organisations and direct writes", async () => {
    expect((await post(coordinator, { kind: "item", study: study.id, item_name: "x" })).status).toBe(400);
    expect((await post(coordinator, { kind: "item", study: study.id, item_name: "Lab certificates", created_by: auditor.id })).status).toBe(400);
    const r = await post(coordinator, { kind: "item", study: study.id, item_name: "Lab certificates (CAP/CLIA) and normal ranges" });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ position: 12, status: "Open", row_version: 1, created_by_email: coordinator.email });
    itemId = r.body.id;
    expect((await post(auditor, { kind: "item", study: study.id, item_name: "Not allowed" })).status).toBe(403);
    expect((await post(outsider, { kind: "item", study: study.id, item_name: "Not mine" })).status).toBe(404);
    expect((await list(outsider)).status).toBe(404);
    const ins = await coordinator.db.from("site_activation_items").insert([{ org_id: org, site_id: siteId, study_id: study.id, item_name: "Direct", status: "Closed" }]);
    expect(ins.error).not.toBeNull();
    const upd = await coordinator.db.from("site_activation_items").update({ status: "Closed" }).eq("id", itemId).select();
    expect(upd.error !== null || (upd.data ?? []).length === 0).toBe(true);
    const del = await coordinator.db.from("site_activation_items").delete().eq("id", itemId).select();
    expect(del.error !== null || (del.data ?? []).length === 0).toBe(true);
    expect((await row(itemId)).status).toBe("Open");
  });

  it("an open item's comment needs no reason; a new description does; done needs initials and stamps who and when", async () => {
    const base = { action: "edit", id: itemId, item_name: "Lab certificates (CAP/CLIA) and normal ranges", reviewer_initials: "", notes: "Asked the lab on Monday" };
    expect((await patch(coordinator, { ...base, row_version: 1 })).body).toMatchObject({ notes: "Asked the lab on Monday", row_version: 2 });
    expect((await patch(coordinator, { ...base, row_version: 2, item_name: "Lab certificates" })).status).toBe(400);
    expect((await patch(coordinator, { ...base, row_version: 9, item_name: "Lab certificates", reason: "Shorter name" })).status).toBe(409);
    expect((await patch(coordinator, { ...base, row_version: 2, item_name: "Lab certificates", reason: "Shorter name" })).body.item_name).toBe("Lab certificates");
    expect((await patch(coordinator, { action: "status", id: itemId, row_version: 3, status: "Closed", initials: "" })).status).toBe(400);
    expect((await patch(coordinator, { action: "status", id: itemId, row_version: 3, status: "Closed", initials: "12" })).status).toBe(400);
    expect((await patch(auditor, { action: "status", id: itemId, row_version: 3, status: "Closed", initials: "AA" })).status).toBe(403);
    const d = await patch(coordinator, { action: "status", id: itemId, row_version: 3, status: "Closed", initials: "CC", text: "Filed in ISF 05.01" });
    expect(d.body).toMatchObject({ status: "Closed", reviewer_initials: "CC", notes: "Filed in ISF 05.01", completed_by: coordinator.id, completed_by_email: coordinator.email });
    expect(d.body.completed_at).not.toBeNull();
    expect((await patch(coordinator, { ...base, row_version: 4, item_name: "Lab certificates", reviewer_initials: "CC", notes: "Filed" })).status).toBe(400);
    expect((await patch(coordinator, { action: "status", id: itemId, row_version: 4, status: "Closed", initials: "CC" })).status).toBe(409);
  });

  it("reopen, not applicable and restore need a reason; a not applicable item can't be edited; every change is audited", async () => {
    expect((await patch(coordinator, { action: "status", id: itemId, row_version: 4, status: "Open", text: "" })).status).toBe(400);
    expect((await patch(coordinator, { action: "status", id: itemId, row_version: 4, status: "Open", text: "Certificate expired" })).body)
      .toMatchObject({ status: "Open", completed_at: null, completed_by: null, reviewer_initials: "" });
    expect((await patch(coordinator, { action: "status", id: itemId, row_version: 5, status: "N/A", text: "No local lab" })).body).toMatchObject({ status: "N/A", na_reason: "No local lab" });
    expect((await patch(coordinator, { action: "edit", id: itemId, row_version: 6, item_name: "Lab certificates", reviewer_initials: "", notes: "x", reason: "Because" })).status).toBe(409);
    expect((await patch(coordinator, { action: "status", id: itemId, row_version: 6, status: "Open", text: "Local lab added" })).body).toMatchObject({ status: "Open", na_reason: null });
    const au = (await admin().from("site360_audit_trail").select("action, actor_id, reason").eq("entity_id", itemId).order("created_at")).data!;
    expect(au.map((a) => a.action)).toEqual(["Activation item added", "Activation item edited", "Activation item edited", "Activation item done",
      "Activation item reopened", "Activation item marked not applicable", "Activation item restored"]);
    expect(au.every((a) => a.actor_id === coordinator.id)).toBe(true);
    expect(au.slice(4).map((a) => a.reason)).toEqual(["Certificate expired", "No local lab", "Local lab added"]);
  });
});
