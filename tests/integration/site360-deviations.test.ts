// Part 69a: Site360 protocol deviations (DEV only). Logged, edited, closed, reopened and voided only through the API
// and its database functions; numbered by the database; read-only for users; audited; other organisations refused;
// Participant360 suggestions still work and get a number when confirmed.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, call, type TestUser } from "./fixtures";
import * as route from "@/app/api/v1/site360/deviations/route";

const fx = new Fixtures();
let org: string, otherOrg: string, siteId: string, otherSiteId: string;
let study: { id: string; code: string }, otherStudy: { id: string; code: string };
let coordinator: TestUser, auditor: TestUser, outsider: TestUser;
let pA: string, pB: string, aeA: string;
let devId: string;

const today = () => new Date().toISOString().slice(0, 10);
const create = (u: TestUser, body: unknown) => call(route.POST, { token: u.token, method: "POST", body });
const patch = (u: TestUser, body: unknown) => call(route.PATCH, { token: u.token, method: "PATCH", body });
const row = async (id: string) => (await admin().from("protocol_deviations").select("*").eq("id", id).single()).data!;
const base = () => ({ study: study.id, participant_id: pA, deviation_date: today(), category: "Missed visit", severity: "Minor",
  description: "Cycle 2 Day 1 visit missed; participant was travelling." });

beforeAll(async () => {
  org = await fx.org("p69a-site", "Site");
  otherOrg = await fx.org("p69a-other", "Site");
  coordinator = await fx.user("p69a-coord", { orgId: org, role: "Site Coordinator" });
  auditor = await fx.user("p69a-aud", { orgId: org, role: "Auditor" });
  outsider = await fx.user("p69a-out", { orgId: otherOrg, role: "Site Coordinator" });
  study = await fx.study(org, "p69a");
  otherStudy = await fx.study(otherOrg, "p69ao");
  const db = admin();
  siteId = (await db.from("sites").insert([{ org_id: org, site_name: `p69a-${fx.runId}` }]).select("id").single()).data!.id;
  otherSiteId = (await db.from("sites").insert([{ org_id: otherOrg, site_name: `p69ao-${fx.runId}` }]).select("id").single()).data!.id;
  await db.from("site_studies").insert([
    { org_id: org, site_id: siteId, study_id: study.id, status: "Active" },
    { org_id: otherOrg, site_id: otherSiteId, study_id: otherStudy.id, status: "Active" }]);
  const { data: ps, error } = await db.from("participants").insert([
    { org_id: org, site_id: siteId, study_id: study.id, participant_code: `A-${fx.runId}`, status: "enrolled" },
    { org_id: org, site_id: siteId, study_id: study.id, participant_code: `B-${fx.runId}`, status: "enrolled" }]).select("id, participant_code");
  if (error) throw error;
  pA = ps!.find((p) => p.participant_code.startsWith("A-"))!.id;
  pB = ps!.find((p) => p.participant_code.startsWith("B-"))!.id;
  aeA = (await db.from("ae_reports").insert([{ org_id: org, site_id: siteId, study_id: study.id, participant_id: pA,
    description: "Nausea", severity: "Mild", relatedness: "Possible", is_serious: false, status: "Open" }]).select("id").single()).data!.id;
});

afterAll(async () => {
  const db = admin();
  await db.from("protocol_deviations").delete().eq("study_id", study.id);
  await db.from("ae_reports").delete().eq("study_id", study.id);
  await db.from("participants").delete().eq("study_id", study.id);
  await db.from("site_studies").delete().in("site_id", [siteId, otherSiteId]);
  await db.from("sites").delete().in("id", [siteId, otherSiteId]);
  await fx.cleanup();
});

describe("logging", () => {
  it("is refused without a sign-in, for another organisation and for an auditor", async () => {
    expect((await call(route.POST, { method: "POST", body: base() })).status).toBe(401);
    expect((await create(outsider, base())).status).toBe(404);
    expect((await create(auditor, base())).status).toBe(403);
  });

  it("refuses bad input and client-set fields", async () => {
    expect((await create(coordinator, { ...base(), category: "Lunch" })).status).toBe(400);
    expect((await create(coordinator, { ...base(), severity: "Huge" })).status).toBe(400);
    expect((await create(coordinator, { ...base(), description: "x" })).status).toBe(400);
    expect((await create(coordinator, { ...base(), deviation_date: "2999-01-01" })).status).toBe(400);
    expect((await create(coordinator, { ...base(), created_at: "2000-01-01" })).status).toBe(400);
    expect((await create(coordinator, { ...base(), participant_id: crypto.randomUUID() })).status).toBe(400);
  });

  it("refuses an AE of another participant", async () => {
    const r = await create(coordinator, { ...base(), participant_id: pB, ae_report_id: aeA });
    expect(r.status).toBe(400);
    expect(r.body.error.message).toMatch(/different participant/);
  });

  it("logs a deviation as Open with a database number, the person, server time and an audit entry", async () => {
    const r = await create(coordinator, { ...base(), ae_report_id: aeA, root_cause: "Travel", capa_required: true, capa_description: "Remind 3 days before" });
    expect(r.status).toBe(201);
    devId = r.body.id;
    expect(r.body).toMatchObject({ status: "Open", deviation_number: "DEV-001", reported_by: coordinator.id, ae_report_id: aeA, row_version: 1 });
    expect(Date.now() - Date.parse(r.body.created_at)).toBeLessThan(120_000);
    const second = await create(coordinator, { ...base(), participant_id: null, category: "Other", severity: "Major" });
    expect(second.body.deviation_number).toBe("DEV-002");
    const { data: a } = await admin().from("site360_audit_trail").select("action, actor_id").eq("entity_id", devId);
    expect(a).toEqual([{ action: "Protocol deviation logged", actor_id: coordinator.id }]);
  });

  it("users can read but not write the table directly", async () => {
    const { data } = await coordinator.db.from("protocol_deviations").select("id").eq("id", devId);
    expect(data).toHaveLength(1);
    const ins = await coordinator.db.from("protocol_deviations").insert([{ org_id: org, site_id: siteId, study_id: study.id, description: "Direct", status: "Open" }]);
    expect(ins.error).not.toBeNull();
    await coordinator.db.from("protocol_deviations").delete().eq("id", devId);
    await coordinator.db.from("protocol_deviations").update({ status: "Closed" }).eq("id", devId);
    expect((await row(devId)).status).toBe("Open");
    const { data: other } = await outsider.db.from("protocol_deviations").select("id").eq("id", devId);
    expect(other).toHaveLength(0);
  });
});

describe("editing, status and void", () => {
  it("edit needs the row_version and a reason, and is audited with old and new", async () => {
    expect((await patch(coordinator, { action: "edit", id: devId, row_version: 1, ...base() })).status).toBe(400);
    expect((await patch(coordinator, { action: "edit", id: devId, row_version: 9, reason: "Typo", ...base() })).status).toBe(409);
    const r = await patch(coordinator, { action: "edit", id: devId, row_version: 1, reason: "Severity reassessed", ...base(), severity: "Major" });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ severity: "Major", row_version: 2, deviation_number: "DEV-001", ae_report_id: null });
    const { data: a } = await admin().from("site360_audit_trail").select("old_value, new_value, reason").eq("entity_id", devId).eq("action", "Protocol deviation edited").single();
    expect(a!.old_value).toContain("Minor");
    expect(a!.new_value).toContain("Major");
    expect(a!.reason).toBe("Severity reassessed");
  });

  it("closing needs a note; closed can't be edited; reopening needs a reason", async () => {
    expect((await patch(coordinator, { action: "status", id: devId, row_version: 2, status: "Closed" })).status).toBe(400);
    const c = await patch(coordinator, { action: "status", id: devId, row_version: 2, status: "Closed", note: "IRB notified" });
    expect(c.status).toBe(200);
    expect(c.body).toMatchObject({ status: "Closed", close_note: "IRB notified", closed_by: coordinator.id });
    expect((await patch(coordinator, { action: "edit", id: devId, row_version: 3, reason: "Change", ...base() })).status).toBe(409);
    expect((await patch(coordinator, { action: "status", id: devId, row_version: 3, status: "Under review" })).status).toBe(409);
    const o = await patch(coordinator, { action: "status", id: devId, row_version: 3, status: "Open", note: "New information" });
    expect(o.body).toMatchObject({ status: "Open", closed_at: null, close_note: null });
  });

  it("void needs a reason, keeps the row and can't be undone; auditor can't", async () => {
    expect((await patch(auditor, { action: "void", id: devId, row_version: 4, reason: "Duplicate" })).status).toBe(403);
    expect((await patch(coordinator, { action: "void", id: devId, row_version: 4, reason: "x" })).status).toBe(400);
    const v = await patch(coordinator, { action: "void", id: devId, row_version: 4, reason: "Entered in error" });
    expect(v.body).toMatchObject({ status: "Voided", void_reason: "Entered in error", voided_by: coordinator.id });
    expect((await patch(coordinator, { action: "status", id: devId, row_version: 5, status: "Open", note: "Undo" })).status).toBe(409);
    expect((await row(devId)).deviation_number).toBe("DEV-001");
  });

  it("another organisation can't change it", async () => {
    expect((await patch(outsider, { action: "void", id: devId, row_version: 5, reason: "Not mine" })).status).toBe(404);
  });
});

describe("Participant360 suggestions", () => {
  it("a suggestion has no number until it counts; then it gets the next one", async () => {
    const db = admin();
    const { data: s } = await db.from("protocol_deviations").insert([{ org_id: org, site_id: siteId, study_id: study.id, participant_id: pA,
      description: "Missed diary entry", deviation_date: today(), category: "Missed diary entry", severity: "Minor", status: "Suggested" }]).select("*").single();
    expect(s!.deviation_number).toBeNull();
    await db.from("protocol_deviations").update({ status: "Open" }).eq("id", s!.id);
    expect((await row(s!.id)).deviation_number).toBe("DEV-003");
  });
});
