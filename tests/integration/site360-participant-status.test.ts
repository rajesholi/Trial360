// Fix 19: Site360 changes a participant's status through POST /api/v1/site360/participants/status (DEV only).
// Access, reason required, forward moves only, server-set dates, audit entry, final statuses, and the stored values
// that Participant360's window rules recognise.
// Requirements (Participant360 URS, docs/participant360/validation/requirements.csv): PTP-04, PTP-05, PTP-41
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, call, type TestUser } from "./fixtures";
import { POST as setStatus } from "@/app/api/v1/site360/participants/status/route";

const fx = new Fixtures();
let org: string;
let otherOrg: string;
let study: { id: string; code: string };
let coordinator: TestUser;
let outsider: TestUser;
const pids: string[] = [];

const post = (token: string, body: unknown) => call(setStatus, { token, method: "POST", body });

async function participant(code: string, status = "screening") {
  const { data, error } = await admin().from("participants").insert([{ org_id: org, study_id: study.id,
    participant_code: `${code}-${fx.runId}`, email: `f19-${code.toLowerCase()}-${fx.runId}@example.test`, status }]).select("id").single();
  if (error) throw error;
  pids.push(data.id);
  return data.id as string;
}
const row = async (id: string) =>
  (await admin().from("participants").select("status, enrolled_at, withdrawn_at, withdrawal_reason").eq("id", id).single()).data!;

beforeAll(async () => {
  org = await fx.org("f19-site", "Site");
  otherOrg = await fx.org("f19-other", "Site");
  study = await fx.study(org, "f19");
  coordinator = await fx.user("f19-coord", { orgId: org, role: "Site Coordinator" });
  outsider = await fx.user("f19-out", { orgId: otherOrg, role: "Site Coordinator" });
});

afterAll(async () => {
  const db = admin();
  if (pids.length) {
    await db.from("p360_audit_trail").delete().in("participant_id", pids);
    await db.from("participant_activities").delete().in("participant_id", pids);
    await db.from("participants").delete().in("id", pids);
  }
  await db.from("p360_audit_trail").delete().eq("org_id", org);
  await fx.cleanup();
});

describe("Site360 participant status changes", () => {
  it("screening to enrolled: server sets the enrolment date and the change is audited with the reason", async () => {
    const id = await participant("A");
    const before = Date.now();
    const r = await post(coordinator.token, { participant_id: id, status: "enrolled", reason: "Consent signed, eligible" });
    expect(r.status).toBe(200);
    expect(r.body.status).toBe("enrolled");
    const p = await row(id);
    expect(p.status).toBe("enrolled");
    expect(new Date(p.enrolled_at!).getTime()).toBeGreaterThanOrEqual(before - 60_000);

    const { data: audit } = await admin().from("p360_audit_trail").select("action, actor_type, actor_id, detail").eq("participant_id", id);
    expect(audit).toHaveLength(1);
    expect(audit![0]).toMatchObject({ action: "Participant status changed", actor_type: "staff", actor_id: coordinator.id,
      detail: { from: "screening", to: "enrolled", reason: "Consent signed, eligible" } });
  });

  it("a capitalised status from elsewhere ('Enrolled') still moves forward", async () => {
    const id = await participant("B", "Enrolled");
    const r = await post(coordinator.token, { participant_id: id, status: "active", reason: "Randomised at visit 2" });
    expect(r.status).toBe(200);
    expect((await row(id)).status).toBe("active");
  });

  it("a reason is required", async () => {
    const id = await participant("C");
    const r = await post(coordinator.token, { participant_id: id, status: "enrolled", reason: " " });
    expect(r.status).toBe(400);
    expect((await row(id)).status).toBe("screening");
  });

  it("skipping ahead (screening to completed) is refused", async () => {
    const id = await participant("D");
    const r = await post(coordinator.token, { participant_id: id, status: "completed", reason: "test skip" });
    expect(r.status).toBe(409);
    expect((await row(id)).status).toBe("screening");
  });

  it("another organisation can't change the status", async () => {
    const id = await participant("E");
    const r = await post(outsider.token, { participant_id: id, status: "enrolled", reason: "not mine" });
    expect(r.status).toBe(404);
    expect((await row(id)).status).toBe("screening");
  });

  it("Withdrawn is refused here: withdrawal has its own route so the kind is recorded (Part 65b)", async () => {
    const id = await participant("F", "enrolled");
    const r = await post(coordinator.token, { participant_id: id, status: "withdrawn", reason: "Participant moved away" });
    expect(r.status).toBe(400);
    const p = await row(id);
    expect(p.status).toBe("enrolled");
    expect(p.withdrawn_at).toBeNull();
  });

  it("lost to follow-up sets the date and reason, and is final", async () => {
    const id = await participant("F2", "enrolled");
    const r = await post(coordinator.token, { participant_id: id, status: "lost_to_follow_up", reason: "No contact for 3 months" });
    expect(r.status).toBe(200);
    const p = await row(id);
    expect(p.withdrawn_at).not.toBeNull();
    expect(p.withdrawal_reason).toBe("No contact for 3 months");
    const again = await post(coordinator.token, { participant_id: id, status: "active", reason: "undo" });
    expect(again.status).toBe(409);
  });

  it("screen failed and lost to follow-up are stored the way Participant360's window rules read them", async () => {
    const a = await participant("G");
    expect((await post(coordinator.token, { participant_id: a, status: "screen_failed", reason: "Not eligible" })).status).toBe(200);
    const b = await participant("H", "active");
    expect((await post(coordinator.token, { participant_id: b, status: "lost_to_follow_up", reason: "No contact for 3 months" })).status).toBe(200);
    for (const id of [a, b]) {
      const { status } = await row(id);
      const { data } = await admin().rpc("p360_participant_ended", { p_status: status });
      expect(data).toBe(true);
    }
  });

  it("the organisation's audit chain is intact", async () => {
    const { data, error } = await admin().rpc("verify_p360_audit_chain", { p_org_id: org });
    expect(error).toBeNull();
    expect((data ?? []).length).toBeGreaterThan(0);
    expect((data ?? []).every((x: { is_valid: boolean }) => x.is_valid)).toBe(true);
  });
});
