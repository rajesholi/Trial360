// ISF rebuild Phase 1 (docs/isf/plan.md): reference model, ISF Index placeholders, Not Applicable with a signed
// approval by another person, Provided by Sponsor, expected counts, reassessment. Rows stay behind on DEV (no deletes).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, call, type TestUser } from "./fixtures";
import * as indexRoute from "@/app/api/v1/isf/index/route";
import * as itemsRoute from "@/app/api/v1/isf/index/[indexId]/items/route";

const fx = new Fixtures();
let org: string;
let siteId: string;
let study: { id: string; code: string };
let coordinator: TestUser;
let pi: TestUser;
let staff: TestUser;
let indexId: string;
let tree: any; // eslint-disable-line @typescript-eslint/no-explicit-any

const items = (fn: (i: any) => boolean) => tree.zones.flatMap((z: any) => z.sections.flatMap((s: any) => s.artifacts.flatMap((a: any) => a.items))).filter(fn); // eslint-disable-line @typescript-eslint/no-explicit-any
const item = (code: string) => items((i) => i.subartifact_code === code)[0];
const act = (user: TestUser, body: unknown) => call(itemsRoute.POST, { token: user.token, method: "POST", body, params: { indexId } });
const reload = async () => { tree = (await get(coordinator)).body; };
async function get(user: TestUser) {
  const res = await indexRoute.GET(new Request(`http://test/api/v1/isf/index?site_id=${siteId}&study_id=${study.id}`, { headers: { Authorization: `Bearer ${user.token}` } }));
  return { status: res.status, body: await res.json() };
}

beforeAll(async () => {
  org = await fx.org("isfidx");
  coordinator = await fx.user("isfidx-coord", { orgId: org, role: "Site Coordinator" });
  pi = await fx.user("isfidx-pi", { orgId: org, role: "Investigator" });
  staff = await fx.user("isfidx-staff", { orgId: org, role: "CRA" });
  study = await fx.study(org, "ISFIDX");
  await fx.member(org, study.id, staff, "CRA");
  // site360_can_access_study admits 'Site Coordinator'/'PI' by role; an 'Investigator' needs study membership.
  await fx.member(org, study.id, pi, "Investigator");
  const { data, error } = await admin().from("sites").insert([{ org_id: org, site_name: `test-${fx.runId}` }]).select("id").single();
  if (error) throw error;
  siteId = data.id;
});
afterAll(async () => { await fx.cleanup(); });

describe("reference model", () => {
  it("is the CDISC ISF RM v1.0: 14 zones, 71 sections, 123 artifacts, 400 subartifacts (284 Core)", async () => {
    const db = coordinator.db;
    const n = async (t: string, f?: (q: any) => any) => (await (f ?? ((q) => q))(db.from(t).select("code", { count: "exact", head: true }).eq("version", "1.0-provisional"))).count; // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(await n("isf_rm_zones")).toBe(14);
    expect(await n("isf_rm_sections")).toBe(71);
    expect(await n("isf_rm_artifacts")).toBe(123);
    expect(await n("isf_rm_subartifacts")).toBe(400);
    expect(await n("isf_rm_subartifacts", (q) => q.eq("inclusion", "Core"))).toBe(284);
  });

  it("can't be changed by users", async () => {
    await coordinator.db.from("isf_rm_zones").update({ name: "Changed" }).eq("code", "ISF_01");
    const { data } = await admin().from("isf_rm_zones").select("name").eq("code", "ISF_01").single();
    expect(data!.name).toBe("Planning and Procedures");
  });
});

describe("starting the ISF", () => {
  it("returns no index before the ISF is started", async () => {
    const res = await get(coordinator);
    expect(res.status).toBe(200);
    expect(res.body.index).toBeNull();
  });

  it("can't be started by site staff", async () => {
    const res = await call(indexRoute.POST, { token: staff.token, method: "POST", body: { site_id: siteId, study_id: study.id } });
    expect(res.status).toBe(403);
  });

  it("creates one placeholder per subartifact, once", async () => {
    const res = await call(indexRoute.POST, { token: coordinator.token, method: "POST", body: { site_id: siteId, study_id: study.id } });
    expect(res.status).toBe(201);
    indexId = res.body.index_id;
    const again = await call(indexRoute.POST, { token: coordinator.token, method: "POST", body: { site_id: siteId, study_id: study.id } });
    expect(again.body.index_id).toBe(indexId);
    await reload();
    expect(tree.counts).toMatchObject({ total: 400, core: 284, applicable: 400, notApplicable: 0 });
    expect(tree.zones).toHaveLength(14);
    expect(tree.zones[4]).toMatchObject({ code: "ISF_05", name: "IRB or IEC" });
    // Core/Recommended belongs to the subartifact (ISF_01.05.16 mixes both).
    expect(item("ISF_01.05.16-01").inclusion).toBe("Core");
    expect(item("ISF_01.05.16-03").inclusion).toBe("Recommended");
    expect(item("ISF_05.02.01-02").name).toBe("Ethics Approval");
  });

  it("is readable by site staff with study access", async () => {
    const res = await get(staff);
    expect(res.body.counts.total).toBe(400);
  });

  it("logs the start in the ISF audit trail", async () => {
    const { data } = await admin().from("isf_audit_trail").select("action, new_value, actor_id").eq("org_id", org).eq("action", "ISF index started");
    expect(data).toHaveLength(1);
    expect(data![0].new_value).toMatch(/^400 placeholders/);
    expect(data![0].actor_id).toBe(coordinator.id);
  });
});

describe("placeholder changes", () => {
  it("can't be written directly, only through the ISF functions", async () => {
    const id = item("ISF_07.05.02-01").id;
    await coordinator.db.from("isf_index_items").update({ applicability: "Provided by Sponsor", expected_count: 9 }).eq("id", id);
    const { data } = await admin().from("isf_index_items").select("applicability, expected_count").eq("id", id).single();
    expect(data).toEqual({ applicability: "Applicable", expected_count: 1 });
  });

  it("sets an expected count (3 sub-investigator CVs) with a reason", async () => {
    const res = await act(coordinator, { action: "expected_count", item_ids: [item("ISF_07.05.02-01").id], count: 3, reason: "Three sub-investigators" });
    expect(res.status).toBe(200);
    await reload();
    expect(item("ISF_07.05.02-01").expected_count).toBe(3);
  });

  it("marks a whole artifact Provided by Sponsor and back", async () => {
    const res = await act(coordinator, { action: "provided_by_sponsor", artifact_codes: ["ISF_02.03.01"], provided: true, reason: "Sponsor holds the IB" });
    expect(res.body.changed).toBe(6);
    await reload();
    expect(items((i) => i.artifact_code === "ISF_02.03.01").every((i: any) => i.applicability === "Provided by Sponsor")).toBe(true); // eslint-disable-line @typescript-eslint/no-explicit-any
    await act(coordinator, { action: "provided_by_sponsor", artifact_codes: ["ISF_02.03.01"], provided: false, reason: "Site keeps a copy" });
  });

  it("refuses site staff", async () => {
    const res = await act(staff, { action: "expected_count", item_ids: [item("ISF_07.05.02-01").id], count: 2, reason: "Two" });
    expect(res.status).toBe(403);
  });
});

describe("Not Applicable", () => {
  const deviceArtifact = "ISF_07.03.08"; // Investigator Agreement (Device): 2 subartifacts

  it("needs a rationale of at least 10 characters", async () => {
    const res = await act(coordinator, { action: "propose_na", artifact_codes: [deviceArtifact], rationale: "No" });
    expect(res.status).toBe(400);
  });

  it("is proposed with a rationale and stays Applicable until approved", async () => {
    const res = await act(coordinator, { action: "propose_na", artifact_codes: [deviceArtifact], rationale: "Drug study, no device used" });
    expect(res.body.changed).toBe(2);
    await reload();
    expect(tree.counts.naPending).toBe(2);
    expect(item("ISF_07.03.08-01")).toMatchObject({ applicability: "Applicable", na_proposed_by_email: coordinator.email });
  });

  it("can't be approved by the person who proposed it", async () => {
    const res = await act(coordinator, { action: "decide_na", artifact_codes: [deviceArtifact], approve: true, password: coordinator.password });
    expect(res.status).toBe(403);
    expect(res.body.error.message).toMatch(/another person must approve/);
  });

  it("needs the approver's correct password", async () => {
    const res = await act(pi, { action: "decide_na", artifact_codes: [deviceArtifact], approve: true, password: "wrong-password" });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/password is not correct/);
    const { data } = await admin().from("isf_audit_trail").select("id").eq("actor_id", pi.id).eq("action", "ISF signature password check failed");
    expect(data!.length).toBe(1);
  });

  it("is approved by the PI with a signature; greyed but visible", async () => {
    const res = await act(pi, { action: "decide_na", artifact_codes: [deviceArtifact], approve: true, password: pi.password });
    expect(res.status).toBe(200);
    const { data: sig } = await admin().from("isf_signature_events").select("*").eq("id", res.body.signature_id).single();
    expect(sig).toMatchObject({ signer_id: pi.id, meaning: "Approved as Not Applicable" });
    expect(sig!.item_ids).toHaveLength(2);
    await reload();
    expect(item("ISF_07.03.08-01")).toMatchObject({ applicability: "Not Applicable", na_rationale: "Drug study, no device used", na_approved_by_email: pi.email });
    expect(tree.counts.notApplicable).toBe(2);
  });

  it("uses each password confirmation once", async () => {
    const { data: proof } = await admin().from("isf_reauth_proofs").select("id, used_at").eq("user_id", pi.id).single();
    expect(proof!.used_at).not.toBeNull();
    await act(coordinator, { action: "propose_na", item_ids: [item("ISF_08.03.02-01").id], rationale: "No QP release at US site" });
    const { error } = await pi.db.rpc("isf_decide_na", { p_index_id: indexId, p_items: [item("ISF_08.03.02-01").id], p_approve: true, p_proof: proof!.id, p_comment: "" });
    expect(error?.message).toMatch(/expired or was already used/);
  });

  it("can be rejected with a reason (signed); the proposal is cleared", async () => {
    const res = await act(pi, { action: "decide_na", item_ids: [item("ISF_08.03.02-01").id], approve: false, comment: "QP certificate is filed by pharmacy", password: pi.password });
    expect(res.status).toBe(200);
    await reload();
    expect(item("ISF_08.03.02-01")).toMatchObject({ applicability: "Applicable", na_proposed_by: null });
  });

  it("can't be set Provided by Sponsor while Not Applicable", async () => {
    const res = await act(coordinator, { action: "provided_by_sponsor", artifact_codes: [deviceArtifact], provided: true, reason: "Sponsor" });
    expect(res.status).toBe(400);
  });

  it("is flagged for reassessment at a protocol amendment and confirmed by the PI", async () => {
    const flag = await act(coordinator, { action: "start_reassessment", reason: "Protocol amendment 2" });
    expect(flag.body.changed).toBe(2);
    await reload();
    expect(tree.counts.reassessDue).toBe(2);
    const confirm = await act(pi, { action: "confirm_na", item_ids: [item("ISF_07.03.08-01").id], comment: "Still no device after amendment 2" });
    expect(confirm.body.changed).toBe(1);
    await reload();
    expect(tree.counts.reassessDue).toBe(1);
  });

  it("goes back to Applicable with a reason", async () => {
    const res = await act(coordinator, { action: "make_applicable", item_ids: [item("ISF_07.03.08-02").id], reason: "Device arm added" });
    expect(res.body.changed).toBe(1);
    await reload();
    expect(item("ISF_07.03.08-02")).toMatchObject({ applicability: "Applicable", na_approved_by_email: null, reassess_due: false });
  });
});

describe("integrity", () => {
  it("never deletes placeholders, indexes or signatures", async () => {
    expect((await admin().from("isf_index_items").delete().eq("index_id", indexId)).error?.message).toMatch(/cannot be deleted/);
    expect((await admin().from("isf_indexes").delete().eq("id", indexId)).error?.message).toMatch(/cannot be deleted/);
    expect((await admin().from("isf_signature_events").delete().eq("org_id", org)).error?.message).toMatch(/append-only/);
  });

  it("keeps the ISF audit chain valid", async () => {
    const { data } = await coordinator.db.rpc("verify_isf_audit_chain", { p_org_id: org });
    expect(data!.length).toBeGreaterThan(10);
    expect(data!.every((r: { is_valid: boolean }) => r.is_valid)).toBe(true);
  });
});
