// Part 64a: Site360 delegation log (DEV only).
// Add (roles, study team only, task list, dates, one open delegation per person), PI-only signing with a password
// re-check (single use), end with a reason, signed rows never change, browsers can't write or delete, audit with
// server time, other organisations see nothing, warnings for missing training and people who left the team.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, apiRequest, call, type TestUser } from "./fixtures";
import { GET as list, POST as addDel } from "@/app/api/v1/site360/delegations/route";
import { POST as signDel } from "@/app/api/v1/site360/delegations/sign/route";
import { DELEGATION_SIGNATURE_MEANING } from "@/lib/site360Delegation";
import { POST as endDel } from "@/app/api/v1/site360/delegations/[delegationId]/end/route";

const fx = new Fixtures();
let org: string, otherOrg: string, siteId: string, otherSiteId: string;
let study: { id: string; code: string }, otherStudy: { id: string; code: string };
let coordinator: TestUser, pi: TestUser, nurse: TestUser, notOnTeam: TestUser, auditor: TestUser, outsider: TestUser;
let delId: string, nurseDelId: string;
const today = new Date().toISOString().slice(0, 10);
const recent = (t: string | null) => !!t && Math.abs(Date.now() - new Date(t).getTime()) < 120_000;
const add = (u: TestUser, body: Record<string, unknown>) => call(addDel, { token: u.token, method: "POST", body: { study: study.id, effective_date: today, ...body } });
const get = async (u: TestUser, s = study.id) => {
  const res = await list(apiRequest(`/api/v1/site360/delegations?study=${s}`, { token: u.token }));
  return { status: res.status, body: await res.json() };
};
const sign = (u: TestUser, ids: string[], password: string) => call(signDel, { token: u.token, method: "POST", body: { study: study.id, ids, password } });
const end = (u: TestUser, id: string, reason: string) => call(endDel, { token: u.token, method: "POST", body: { reason }, params: { delegationId: id } });

beforeAll(async () => {
  org = await fx.org("p64a-site", "Site");
  otherOrg = await fx.org("p64a-other", "Site");
  coordinator = await fx.user("p64a-coord", { orgId: org, role: "Site Coordinator" });
  pi = await fx.user("p64a-pi", { orgId: org, role: "Investigator" });
  nurse = await fx.user("p64a-nurse", { orgId: org, role: "Site Coordinator" });
  notOnTeam = await fx.user("p64a-noteam", { orgId: org, role: "Site Coordinator" });
  auditor = await fx.user("p64a-aud", { orgId: org, role: "Auditor" });
  outsider = await fx.user("p64a-out", { orgId: otherOrg, role: "Site Coordinator" });
  study = await fx.study(org, "p64a");
  otherStudy = await fx.study(otherOrg, "p64o");
  const db = admin();
  siteId = (await db.from("sites").insert([{ org_id: org, site_name: `p64a-${fx.runId}` }]).select("id").single()).data!.id;
  otherSiteId = (await db.from("sites").insert([{ org_id: otherOrg, site_name: `p64o-${fx.runId}` }]).select("id").single()).data!.id;
  await db.from("site_studies").insert([
    { org_id: org, site_id: siteId, study_id: study.id, status: "Active" },
    { org_id: otherOrg, site_id: otherSiteId, study_id: otherStudy.id, status: "Active" }]);
  const member = (u: TestUser, role: string) => ({ org_id: org, study_id: study.id, user_id: u.id, email: u.email, full_name: u.email, role, is_active: true });
  const { error } = await db.from("study_members").insert([member(coordinator, "CRC"), member(pi, "PI"), member(nurse, "CRC")]);
  if (error) throw error;
});

afterAll(async () => {
  const db = admin();
  // Delegations and audit rows can't be deleted (by design) and stay on DEV as test evidence, like the IP ledger.
  await db.from("study_members").delete().in("study_id", [study.id, otherStudy.id]);
  await fx.cleanup();
});

describe("adding", () => {
  it("a coordinator adds a delegation for a study team member; server stamps and audit", async () => {
    const r = await add(coordinator, { staff_user_id: nurse.id, task_codes: ["vitals", "ip_dispensing", "vitals"], role: "Research nurse", expiry_date: "2099-12-31" });
    expect(r.status).toBe(201);
    nurseDelId = r.body.id;
    expect(r.body.task_codes).toEqual(["ip_dispensing", "vitals"]);
    expect(r.body.signed_by_pi).toBe(false);
    expect(r.body.site_id).toBe(siteId);
    expect(r.body.created_by).toBe(coordinator.id);
    expect(recent(r.body.created_at)).toBe(true);
    const { data: a } = await admin().from("site360_audit_trail").select("action, actor_id, created_at").eq("entity_id", nurseDelId);
    expect(a?.[0]?.action).toBe("Delegation added");
    expect(a?.[0]?.actor_id).toBe(coordinator.id);
    expect(recent(a?.[0]?.created_at)).toBe(true);
  });

  it("refuses a person who is not on the study team", async () => {
    const r = await add(coordinator, { staff_user_id: notOnTeam.id, task_codes: ["vitals"] });
    expect(r.status).toBe(400);
    expect(String(r.body.error.message)).toMatch(/study team first/);
  });

  it("refuses an unknown task, Other without a description, and an end date before the start", async () => {
    expect((await add(coordinator, { staff_user_id: coordinator.id, task_codes: ["juggling"] })).status).toBe(400);
    expect((await add(coordinator, { staff_user_id: coordinator.id, task_codes: ["other"] })).status).toBe(400);
    expect((await add(coordinator, { staff_user_id: coordinator.id, task_codes: ["consent"], effective_date: "2030-01-10", expiry_date: "2030-01-01" })).status).toBe(400);
  });

  it("one open delegation per person per study", async () => {
    const r = await add(coordinator, { staff_user_id: nurse.id, task_codes: ["ecg"] });
    expect(r.status).toBe(400);
    expect(String(r.body.error.message)).toMatch(/already has a delegation/);
  });

  it("an auditor reads but can't add; another organisation sees nothing and can't add", async () => {
    expect((await add(auditor, { staff_user_id: coordinator.id, task_codes: ["consent"] })).status).toBe(403);
    expect((await get(auditor)).status).toBe(200);
    expect((await add(outsider, { staff_user_id: coordinator.id, task_codes: ["consent"] })).status).toBe(404);
    expect((await get(outsider)).status).toBe(404);
    const { data } = await outsider.db.from("staff_delegations").select("id").eq("id", nurseDelId);
    expect(data?.length ?? 0).toBe(0);
  });
});

describe("the list", () => {
  it("shows status, missing training, and who may sign", async () => {
    const r = await add(coordinator, { staff_user_id: coordinator.id, task_codes: ["consent", "other"], other_task: "Courier bookings" });
    expect(r.status).toBe(201);
    delId = r.body.id;
    const asCoord = await get(coordinator);
    expect(asCoord.status).toBe(200);
    expect(asCoord.body.can_edit).toBe(true);
    expect(asCoord.body.can_sign).toBe(false);
    const row = asCoord.body.delegations.find((d: { id: string }) => d.id === nurseDelId);
    expect(row.status).toBe("Awaiting PI signature");
    expect(row.warnings.join(" ")).toMatch(/No current training/);
    expect(asCoord.body.team.map((m: { user_id: string }) => m.user_id)).toContain(nurse.id);
    expect((await get(pi)).body.can_sign).toBe(true);
  });

  it("current training removes the training warning", async () => {
    const { data: ix, error: ixErr } = await admin().from("isf_indexes").insert([{ org_id: org, site_id: siteId, study_id: study.id, rm_version: "1.0-provisional" }]).select("id").single();
    if (ixErr) throw ixErr;
    const { error } = await admin().from("isf_training_records").insert([{ index_id: ix!.id, org_id: org, site_id: siteId, study_id: study.id, user_id: nurse.id, user_email: nurse.email, topic: "Protocol v1", trained_on: today, valid_until: "2099-12-31", recorded_by: coordinator.id, recorded_by_email: coordinator.email }]);
    if (error) throw error;
    const row = (await get(coordinator)).body.delegations.find((d: { id: string }) => d.id === nurseDelId);
    expect(row.warnings.join(" ")).not.toMatch(/training/);
  });
});

describe("signing", () => {
  it("only the PI can sign", async () => {
    const r = await sign(coordinator, [nurseDelId], coordinator.password);
    expect(r.status).toBe(403);
    expect(String(r.body.error.message)).toMatch(/Only the study's PI/);
  });

  it("needs the PI's correct password", async () => {
    const r = await sign(pi, [nurseDelId], "wrong-password");
    expect(r.status).toBe(400);
    expect(String(r.body.error.message)).toMatch(/password is not correct/);
  });

  it("the PI signs two delegations at once; server stamps; audit per delegation", async () => {
    const r = await sign(pi, [nurseDelId, delId], pi.password);
    expect(r.status).toBe(200);
    expect(r.body.signed).toBe(2);
    const row = (await admin().from("staff_delegations").select("signed_by_pi, signed_by, signed_at, signature_proof_id, signature_meaning").eq("id", nurseDelId).single()).data!;
    expect(row.signature_meaning).toBe(DELEGATION_SIGNATURE_MEANING);
    expect(row.signed_by_pi).toBe(true);
    expect(row.signed_by).toBe(pi.id);
    expect(recent(row.signed_at)).toBe(true);
    expect(row.signature_proof_id).toBeTruthy();
    const { data: a } = await admin().from("site360_audit_trail").select("action").eq("entity_id", nurseDelId).eq("action", "Delegation signed by PI");
    expect(a?.length).toBe(1);
    const listed = (await get(coordinator)).body.delegations.find((d: { id: string }) => d.id === nurseDelId);
    expect(listed.status).toBe("Active");
  });

  it("a signed delegation can't be signed again", async () => {
    const r = await sign(pi, [nurseDelId], pi.password);
    expect(r.status).toBe(400);
    expect(String(r.body.error.message)).toMatch(/already signed/);
  });

  it("a password proof can't be reused", async () => {
    const { data: proof } = await admin().from("isf_reauth_proofs").insert([{ user_id: pi.id, purpose: "site_delegation_sign" }]).select("id").single();
    const add2 = await add(coordinator, { staff_user_id: pi.id, task_codes: ["ae_assessment"] });
    expect(add2.status).toBe(201);
    const first = await pi.db.rpc("site360_delegation_sign", { p_study: study.id, p_ids: [add2.body.id], p_proof: proof!.id });
    expect(first.error).toBeNull();
    const add3 = await add(coordinator, { staff_user_id: nurse.id, task_codes: ["ecg"] });
    expect(add3.status).toBe(400); // nurse still has an open delegation
    const again = await pi.db.rpc("site360_delegation_sign", { p_study: study.id, p_ids: [add2.body.id], p_proof: proof!.id });
    expect(again.error?.message).toBe("proof_expired");
  });
});

describe("protection", () => {
  it("browsers can't insert, change or delete delegations directly", async () => {
    await coordinator.db.from("staff_delegations").update({ task_codes: ["consent"], signed_by_pi: true }).eq("id", delId);
    await coordinator.db.from("staff_delegations").delete().eq("id", delId);
    const ins = await coordinator.db.from("staff_delegations").insert([{ org_id: org, site_id: siteId, study_id: study.id, staff_user_id: coordinator.id, task_codes: ["consent"], effective_date: today, signed_by_pi: true }]);
    expect(ins.error).not.toBeNull();
    const row = (await admin().from("staff_delegations").select("task_codes").eq("id", delId).single()).data!;
    expect(row.task_codes).toEqual(["consent", "other"]);
  });

  it("even the service role can't change what was delegated or delete the row", async () => {
    const upd = await admin().from("staff_delegations").update({ task_codes: ["vitals"] }).eq("id", delId);
    expect(upd.error?.message).toMatch(/cannot be changed/);
    const del = await admin().from("staff_delegations").delete().eq("id", delId);
    expect(del.error?.message).toMatch(/never deleted/);
  });
});

describe("ending", () => {
  it("needs a reason; the row stays; audit; then a new delegation can be added", async () => {
    expect((await end(coordinator, nurseDelId, "x")).status).toBe(400);
    expect((await end(auditor, nurseDelId, "Left the site")).status).toBe(403);
    const r = await end(coordinator, nurseDelId, "Tasks changed");
    expect(r.status).toBe(200);
    expect(r.body.end_reason).toBe("Tasks changed");
    expect(r.body.ended_by).toBe(coordinator.id);
    expect(recent(r.body.ended_at)).toBe(true);
    expect((await end(coordinator, nurseDelId, "Again")).status).toBe(400);
    const { data: a } = await admin().from("site360_audit_trail").select("reason").eq("entity_id", nurseDelId).eq("action", "Delegation ended");
    expect(a?.[0]?.reason).toBe("Tasks changed");
    const listed = (await get(coordinator)).body.delegations.find((d: { id: string }) => d.id === nurseDelId);
    expect(listed.status).toBe("Ended");
    expect(listed.warnings).toEqual([]);
    expect((await add(coordinator, { staff_user_id: nurse.id, task_codes: ["vitals", "ecg"] })).status).toBe(201);
  });

  it("someone who left the study team is flagged", async () => {
    await admin().from("study_members").update({ is_active: false, deactivated_at: new Date().toISOString(), deactivation_reason: "Left" }).eq("study_id", study.id).eq("user_id", nurse.id);
    const body = (await get(coordinator)).body;
    const open = body.delegations.find((d: { staff_user_id: string; ended_at: string | null }) => d.staff_user_id === nurse.id && !d.ended_at);
    expect(open.warnings.join(" ")).toMatch(/no longer on the study team/);
    expect(body.team.map((m: { user_id: string }) => m.user_id)).not.toContain(nurse.id);
  });
});
