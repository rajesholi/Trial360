// Portal sign-in reads (migration 20261201000001): a Participant360 participant reads only their own rows by
// their sign-in email; an invited Site360 member (not the organisation's creator) can read their organisation's type.
// Requirements (Participant360 URS, docs/participant360/validation/requirements.csv): PTP-03, PTP-15, PTP-18
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, type TestUser } from "./fixtures";

const fx = new Fixtures();
let siteOrg: string;
let otherOrg: string;
let study: { id: string; code: string };
let coordinator: TestUser;
let patient: TestUser;
let patientId: string;
let otherPatientId: string;

beforeAll(async () => {
  siteOrg = await fx.org("portal-site", "Site");
  otherOrg = await fx.org("portal-other", "Site");
  study = await fx.study(siteOrg, "portal");
  coordinator = await fx.user("portal-coord", { orgId: siteOrg, role: "Site Coordinator" });
  patient = await fx.user("portal-patient");

  const { data, error } = await admin().from("participants").insert([
    // Mixed case: the match ignores case.
    { org_id: siteOrg, study_id: study.id, participant_code: `P-${fx.runId}-1`, email: patient.email.toUpperCase(), status: "enrolled" },
    { org_id: siteOrg, study_id: study.id, participant_code: `P-${fx.runId}-2`, email: `someone-${fx.runId}@example.test`, status: "enrolled" },
  ]).select("id, participant_code");
  if (error) throw error;
  patientId = data.find((p) => p.participant_code.endsWith("-1"))!.id;
  otherPatientId = data.find((p) => p.participant_code.endsWith("-2"))!.id;

  const acts = await admin().from("participant_activities").insert([
    { participant_id: patientId, study_id: study.id, activity_type: "diary", status: "due", window_start: new Date().toISOString() },
    { participant_id: otherPatientId, study_id: study.id, activity_type: "diary", status: "due", window_start: new Date().toISOString() },
  ]);
  if (acts.error) throw acts.error;
});

afterAll(async () => {
  const ids = [patientId, otherPatientId].filter(Boolean);
  if (ids.length) {
    await admin().from("participant_responses").delete().in("participant_id", ids);
    await admin().from("participant_activities").delete().in("participant_id", ids);
    await admin().from("participants").delete().in("id", ids);
  }
  await fx.cleanup();
});

describe("Participant360 sign-in", () => {
  it("a participant finds their own row by sign-in email, as the login page does", async () => {
    const { data, error } = await patient.db.from("participants").select("id").eq("email", patient.email.toUpperCase()).single();
    expect(error).toBeNull();
    expect(data?.id).toBe(patientId);
  });

  it("a participant sees only their own participant row and activities", async () => {
    const rows = await patient.db.from("participants").select("id");
    expect(rows.error).toBeNull();
    expect(rows.data!.map((r) => r.id)).toEqual([patientId]);

    const acts = await patient.db.from("participant_activities").select("participant_id");
    expect(acts.error).toBeNull();
    expect(acts.data!.length).toBe(1);
    expect(acts.data![0].participant_id).toBe(patientId);
  });

  // Part 45: answers are saved only through p360_submit_response (POST /api/v1/p360/responses, covered in
  // p360-accounts.test.ts). The database still stamps server times and keeps answers unchangeable.
  it("a participant cannot insert responses directly, for themselves or someone else", async () => {
    const own = await patient.db.from("participant_responses").insert([{
      participant_id: patientId, payload: { q1: 3 }, entered_at_device: new Date().toISOString() }]);
    expect(own.error).not.toBeNull();
    const other = await patient.db.from("participant_responses").insert([{ participant_id: otherPatientId, payload: {} }]);
    expect(other.error).not.toBeNull();
  });

  it("a saved response keeps server timestamps and cannot be changed or removed by the participant", async () => {
    const past = "2020-01-01T00:00:00Z";
    const ins = await admin().from("participant_responses").insert([{
      participant_id: patientId, payload: { q1: 3 }, entered_at_device: new Date(Date.now() - 60_000).toISOString(),
      received_at_server: past, created_at: past,
    }]).select("id, received_at_server, created_at, sync_delay_seconds").single();
    expect(ins.error).toBeNull();
    expect(new Date(ins.data!.received_at_server).getFullYear()).toBeGreaterThan(2020);
    expect(new Date(ins.data!.created_at).getFullYear()).toBeGreaterThan(2020);
    expect(ins.data!.sync_delay_seconds).toBeGreaterThanOrEqual(55);

    await patient.db.from("participant_responses").update({ payload: { q1: 9 } }).eq("id", ins.data!.id);
    await patient.db.from("participant_responses").delete().eq("id", ins.data!.id);
    const { data: still } = await admin().from("participant_responses").select("payload").eq("id", ins.data!.id).single();
    expect(still?.payload).toEqual({ q1: 3 });
  });
});

describe("Site360 sign-in", () => {
  it("an invited member (not the creator) reads their organisation's type", async () => {
    const { data, error } = await coordinator.db.from("organizations").select("type").eq("id", siteOrg).single();
    expect(error).toBeNull();
    expect(data?.type).toBe("Site");
  });

  it("a member cannot read another organisation or change their own", async () => {
    const other = await coordinator.db.from("organizations").select("id").eq("id", otherOrg);
    expect(other.data ?? []).toEqual([]);

    await coordinator.db.from("organizations").update({ name: "renamed" }).eq("id", siteOrg);
    const { data } = await admin().from("organizations").select("name").eq("id", siteOrg).single();
    expect(data?.name).not.toBe("renamed");
  });
});
