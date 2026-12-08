// Part 62c: Site360 safety follow-up and the SAE 24-hour clock (DEV only). Events are written only through
// /api/v1/site360/safety; the database numbers them, sets "report to sponsor by" from the awareness time, needs a
// reason for changes, the outcome to close, and "sponsor notified" before an SAE closes; follow-ups are append-only;
// nothing is deleted; every change is audited; read-only roles and other organisations are refused.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, apiRequest, call, type TestUser } from "./fixtures";
import * as safety from "@/app/api/v1/site360/safety/route";
import * as summary from "@/app/api/v1/site360/summary/route";

const fx = new Fixtures();
let org: string, otherOrg: string, siteId: string, otherSiteId: string;
let study: { id: string; code: string }, otherStudy: { id: string; code: string };
let coordinator: TestUser, auditor: TestUser, outsider: TestUser;
let pA: string, pOther: string, aeId: string, saeId: string;
const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();

const report = (u: TestUser, body: Record<string, unknown>) => call(safety.POST, { token: u.token, method: "POST",
  body: { study: study.id, participant_id: pA, severity: "Mild", relatedness: "Possible", description: "Headache", ...body } });
const patch = (u: TestUser, body: Record<string, unknown>) => call(safety.PATCH, { token: u.token, method: "PATCH", body });
const row = async (id: string) => (await admin().from("ae_reports").select("*").eq("id", id).single()).data!;
const editBody = async (id: string, extra: Record<string, unknown>) => {
  const a = await row(id);
  return { action: "edit", id, row_version: a.row_version, study: study.id, participant_id: a.participant_id, ae_number: a.ae_number,
    description: a.description, severity: a.severity, relatedness: a.relatedness, outcome: a.outcome, is_serious: a.is_serious,
    sae_category: a.sae_category, awareness_at: a.awareness_at, reason: "Update from the PI", ...extra };
};

beforeAll(async () => {
  org = await fx.org("p62c-site", "Site");
  otherOrg = await fx.org("p62c-other", "Site");
  coordinator = await fx.user("p62c-coord", { orgId: org, role: "Site Coordinator" });
  auditor = await fx.user("p62c-aud", { orgId: org, role: "Auditor" });
  outsider = await fx.user("p62c-out", { orgId: otherOrg, role: "Site Coordinator" });
  study = await fx.study(org, "p62c");
  otherStudy = await fx.study(otherOrg, "p62co");
  const db = admin();
  siteId = (await db.from("sites").insert([{ org_id: org, site_name: `p62c-${fx.runId}` }]).select("id").single()).data!.id;
  otherSiteId = (await db.from("sites").insert([{ org_id: otherOrg, site_name: `p62co-${fx.runId}` }]).select("id").single()).data!.id;
  await db.from("site_studies").insert([
    { org_id: org, site_id: siteId, study_id: study.id, status: "Active" },
    { org_id: otherOrg, site_id: otherSiteId, study_id: otherStudy.id, status: "Active" }]);
  pA = (await db.from("participants").insert([{ org_id: org, site_id: siteId, study_id: study.id, participant_code: `S-${fx.runId}`, status: "active" }]).select("id").single()).data!.id;
  pOther = (await db.from("participants").insert([{ org_id: otherOrg, site_id: otherSiteId, study_id: otherStudy.id, participant_code: `O-${fx.runId}`, status: "active" }]).select("id").single()).data!.id;
});

afterAll(async () => {
  const db = admin();
  await db.from("ae_followups").delete().in("study_id", [study.id, otherStudy.id]);
  await db.from("ae_reports").delete().in("study_id", [study.id, otherStudy.id]);
  await db.from("participants").delete().in("study_id", [study.id, otherStudy.id]);
  await db.from("site_studies").delete().in("site_id", [siteId, otherSiteId]);
  await db.from("sites").delete().in("id", [siteId, otherSiteId]);
  await fx.cleanup();
});

describe("reporting", () => {
  it("an AE gets the next number; reporter and dates come from the server", async () => {
    const r = await report(coordinator, { onset_date: new Date().toISOString().slice(0, 10) });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ ae_number: "AE-001", status: "Open", is_serious: false, sponsor_due_at: null, reported_by: coordinator.id, row_version: 1 });
    aeId = r.body.id;
    expect((await report(coordinator, { reported_by: auditor.id })).status).toBe(400); // the browser can't send who reported
  });

  it("an SAE needs the seriousness criterion and the awareness time; the deadline is awareness + 24 h", async () => {
    expect((await report(coordinator, { is_serious: true, awareness_at: hoursAgo(2) })).status).toBe(400);
    expect((await report(coordinator, { is_serious: true, sae_category: "Hospitalisation" })).status).toBe(400);
    expect((await report(coordinator, { is_serious: true, sae_category: "Hospitalisation", awareness_at: new Date(Date.now() + 3600_000).toISOString() })).status).toBe(400);
    const aware = hoursAgo(30);
    const r = await report(coordinator, { is_serious: true, sae_category: "Hospitalisation", awareness_at: aware, severity: "Severe", ae_number: "SP-17/A" });
    expect(r.status).toBe(201);
    saeId = r.body.id;
    expect(r.body.ae_number).toBe("SP-17/A");
    expect(new Date(r.body.sponsor_due_at).getTime() - new Date(aware).getTime()).toBe(24 * 3600_000);
    expect((await report(coordinator, { ae_number: "SP-17/A" })).status).toBe(409);
  });

  it("the Summary lists the SAE whose sponsor report is late, by participant code", async () => {
    const r = await summary.GET(apiRequest(`/api/v1/site360/summary?study=${study.id}`, { token: coordinator.token }));
    const body = await r.json();
    expect(body.attention.saes).toEqual([expect.objectContaining({ id: saeId, ae_number: "SP-17/A", participant_code: `S-${fx.runId}`, late: true })]);
    expect(body.counts.open_saes).toBe(1);
  });

  it("refuses read-only roles, other organisations' participants, and direct writes", async () => {
    expect((await report(auditor, {})).status).toBe(403);
    expect((await report(coordinator, { participant_id: pOther })).status).toBe(400);
    expect((await call(safety.POST, { token: outsider.token, method: "POST", body: { study: study.id, participant_id: pA, severity: "Mild", relatedness: "Possible", description: "x y z" } })).status).toBe(404);
    const ins = await coordinator.db.from("ae_reports").insert([{ org_id: org, site_id: siteId, study_id: study.id, participant_id: pA, description: "Direct", status: "Open" }]);
    expect(ins.error).not.toBeNull();
    const upd = await coordinator.db.from("ae_reports").update({ status: "Closed" }).eq("id", aeId).select();
    expect(upd.error !== null || (upd.data ?? []).length === 0).toBe(true);
    const del = await coordinator.db.from("ae_reports").delete().eq("id", aeId).select();
    expect(del.error !== null || (del.data ?? []).length === 0).toBe(true);
    expect((await row(aeId)).status).toBe("Open");
  });
});

describe("follow-up and closing", () => {
  it("edits need a reason and the current version; upgrading to SAE starts the clock", async () => {
    expect((await patch(coordinator, { ...(await editBody(aeId, { severity: "Moderate" })), reason: "" })).status).toBe(400);
    expect((await patch(coordinator, { ...(await editBody(aeId, { severity: "Moderate" })), row_version: 9 })).status).toBe(409);
    const ok = await patch(coordinator, await editBody(aeId, { severity: "Moderate", is_serious: true, sae_category: "Important medical event", awareness_at: hoursAgo(1) }));
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ severity: "Moderate", is_serious: true, row_version: 2 });
    expect(ok.body.sponsor_due_at).not.toBeNull();
  });

  it("follow-ups are added to open events, in order, and can't be written directly", async () => {
    expect((await patch(coordinator, { action: "followup", id: saeId, note: "Discharged from hospital" })).status).toBe(200);
    expect((await patch(coordinator, { action: "followup", id: saeId, note: "Labs normal" })).status).toBe(200);
    const g = await safety.GET(apiRequest(`/api/v1/site360/safety?ae=${saeId}`, { token: coordinator.token }));
    const body = await g.json();
    expect(body.followups.map((f: { note: string }) => f.note)).toEqual(["Discharged from hospital", "Labs normal"]);
    expect(body.followups[0].created_by_email).toBe(coordinator.email);
    const o = await (await safety.GET(apiRequest(`/api/v1/site360/safety?ae=${saeId}`, { token: outsider.token }))).json();
    expect(o.followups).toEqual([]);
    const ins = await coordinator.db.from("ae_followups").insert([{ org_id: org, site_id: siteId, study_id: study.id, ae_id: saeId, note: "Direct" }]);
    expect(ins.error).not.toBeNull();
  });

  it("an SAE can't close until the sponsor is notified and the outcome is recorded", async () => {
    let a = await row(saeId);
    expect((await patch(coordinator, { action: "status", id: saeId, row_version: a.row_version, status: "Closed", note: "Resolved" })).status).toBe(400);
    expect((await patch(coordinator, { action: "notify", id: aeId, row_version: (await row(aeId)).row_version, notified_at: hoursAgo(0.5), method: "Email" })).status).toBe(200);
    expect((await patch(coordinator, { action: "notify", id: saeId, row_version: a.row_version, notified_at: hoursAgo(31), method: "Email" })).status).toBe(400); // before awareness
    const n = await patch(coordinator, { action: "notify", id: saeId, row_version: a.row_version, notified_at: hoursAgo(2), method: "Phone", reference: "SAE-0042" });
    expect(n.status).toBe(200);
    expect(n.body).toMatchObject({ sponsor_notified_method: "Phone", sponsor_reference: "SAE-0042", sponsor_notified_by: coordinator.id });
    a = await row(saeId);
    expect((await patch(coordinator, { action: "notify", id: saeId, row_version: a.row_version, notified_at: hoursAgo(3), method: "Phone" })).status).toBe(400); // correction needs a reason
    expect((await patch(coordinator, { action: "status", id: saeId, row_version: a.row_version, status: "Closed", note: "Resolved" })).status).toBe(400); // no outcome yet
    expect((await patch(coordinator, await editBody(saeId, { outcome: "Recovered" }))).status).toBe(200);
    a = await row(saeId);
    const c = await patch(coordinator, { action: "status", id: saeId, row_version: a.row_version, status: "Closed", note: "Recovered, sponsor query answered" });
    expect(c.status).toBe(200);
    expect(c.body).toMatchObject({ status: "Closed", closed_by: coordinator.id, close_note: "Recovered, sponsor query answered" });
    expect(c.body.resolved_date).not.toBeNull();
    expect((await patch(coordinator, { action: "followup", id: saeId, note: "After closing" })).status).toBe(409);
  });

  it("reopen and void need a reason; nothing is deleted; every change is audited", async () => {
    let a = await row(saeId);
    const re = await patch(coordinator, { action: "status", id: saeId, row_version: a.row_version, status: "Open", note: "Sponsor asked for more data" });
    expect(re.body).toMatchObject({ status: "Open", closed_at: null });
    a = await row(aeId);
    const v = await patch(coordinator, { action: "status", id: aeId, row_version: a.row_version, status: "Voided", note: "Entered for the wrong participant" });
    expect(v.body).toMatchObject({ status: "Voided", voided_by: coordinator.id, void_reason: "Entered for the wrong participant" });
    expect((await admin().from("ae_reports").select("id").in("id", [aeId, saeId])).data!.length).toBe(2);
    const { data } = await admin().from("site360_audit_trail").select("action, actor_id").eq("entity_id", saeId).order("created_at");
    expect(data!.map((x) => x.action)).toEqual(["SAE reported", "AE follow-up added", "AE follow-up added", "Sponsor notified of SAE", "AE edited", "AE closed", "AE reopened"]);
    expect(data!.every((x) => x.actor_id === coordinator.id)).toBe(true);
    const aeAudit = (await admin().from("site360_audit_trail").select("action").eq("entity_id", aeId).order("created_at")).data!.map((x) => x.action);
    expect(aeAudit).toEqual(["AE reported", "AE upgraded to SAE", "Sponsor notified of SAE", "AE voided"]);
  });
});

// Compliance review fixes: edits after the sponsor was told, and full audit values.
describe("after the sponsor was told", () => {
  let id: string;
  it("awareness can't move after the notification; a downgrade clears it and the audit keeps it", async () => {
    const r = await report(coordinator, { is_serious: true, sae_category: "Disability", awareness_at: hoursAgo(5), narrative: "Fell at home" });
    id = r.body.id;
    expect((await patch(coordinator, { action: "notify", id, row_version: 1, notified_at: hoursAgo(4), method: "Email" })).status).toBe(200);
    expect((await patch(coordinator, await editBody(id, { awareness_at: hoursAgo(1) }))).status).toBe(400);
    const d = await patch(coordinator, await editBody(id, { is_serious: false, sae_category: null, awareness_at: null, narrative: "Fell at home, not serious after PI review" }));
    expect(d.status).toBe(200);
    expect(d.body).toMatchObject({ is_serious: false, sponsor_notified_at: null, sponsor_due_at: null });
    const { data } = await admin().from("site360_audit_trail").select("action, old_value, new_value").eq("entity_id", id).order("created_at");
    const down = data!.find((x) => x.action === "SAE downgraded to AE")!;
    expect(down.old_value).toContain("Sponsor notified");
    expect(down.old_value).toContain(`Participant S-${fx.runId}`);
    expect(down.new_value).toContain("Narrative: Fell at home, not serious after PI review");
  });
});
