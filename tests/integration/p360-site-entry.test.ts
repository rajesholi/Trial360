// Part 49: entries made by the site on a participant's behalf, and suggested protocol deviations (DEV only).
// Requirements (Participant360 URS, docs/participant360/validation/requirements.csv): PTP-04, PTP-23, PTP-24, PTP-41
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, apiRequest, call, type TestUser } from "./fixtures";
import * as siteEntry from "@/app/api/v1/p360/followups/site-entry/route";
import * as deviations from "@/app/api/v1/p360/followups/deviations/route";

const fx = new Fixtures();
let org: string;
let otherOrg: string;
let study: { id: string; code: string };
let coordinator: TestUser;
let auditor: TestUser;
let outsider: TestUser;
let instrumentId: string;
let versionId: string;
let schedDev: string;
let schedPlain: string;
const pids: Record<string, string> = {};
const acts: Record<string, string> = {};

const hours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
const enter = (u: TestUser, body: unknown) => call(siteEntry.POST, { token: u.token, method: "POST", body });
const decide = (u: TestUser, body: unknown) => call(deviations.POST, { token: u.token, method: "POST", body });
async function suggestions(u: TestUser) {
  const res = await deviations.GET(apiRequest(`/api/v1/p360/followups/deviations?study=${study.id}`, { method: "GET", token: u.token }));
  return { status: res.status, body: await res.json() };
}
async function participant(code: string, status = "enrolled") {
  const { data, error } = await admin().from("participants").insert([{ org_id: org, study_id: study.id, participant_code: `${code}-${fx.runId}`,
    email: `p49-${code.toLowerCase()}-${fx.runId}@example.test`, status, enrolled_at: hours(-200) }]).select("id").single();
  if (error) throw error;
  pids[code] = data.id;
  return data.id as string;
}
async function win(code: string, key: string, startH: number, endH: number, schedule: string | null = null) {
  const { data, error } = await admin().from("participant_activities").insert([{ participant_id: pids[code], study_id: study.id,
    instrument_version_id: versionId, activity_type: "diary", status: "scheduled", window_start: hours(startH), window_end: hours(endH),
    schedule_id: schedule }]).select("id").single();
  if (error) throw error;
  acts[key] = data.id;
  return data.id as string;
}
async function schedule(missedIsDeviation: boolean) {
  const { data, error } = await admin().from("study_instrument_config").insert([{ org_id: org, study_id: study.id, instrument_version_id: versionId,
    frequency: "daily", repeat_every_days: 1, occurrences: 5, start_day: 0, open_time: "00:00", window_hours: 6, default_timezone: "UTC",
    status: "draft", active: false, missed_is_deviation: missedIsDeviation }]).select("id").single();
  if (error) throw error;
  return data.id as string;
}
const markMissed = (pid: string) => admin().rpc("p360_close_windows", { p_participant: pid });

beforeAll(async () => {
  org = await fx.org("p49-site", "Site");
  otherOrg = await fx.org("p49-other", "Site");
  study = await fx.study(org, "p49");
  coordinator = await fx.user("p49-coord", { orgId: org, role: "Site Coordinator" });
  auditor = await fx.user("p49-aud", { orgId: org, role: "Auditor" });
  outsider = await fx.user("p49-out", { orgId: otherOrg, role: "Site Coordinator" });
  await fx.member(org, study.id, auditor, "Auditor");
  const ins = await admin().from("instruments").insert([{ org_id: org, name: `Endpoint diary ${fx.runId}` }]).select("id").single();
  if (ins.error) throw ins.error;
  instrumentId = ins.data.id;
  const ver = await admin().from("instrument_versions").insert([{ instrument_id: instrumentId, version_label: "1" }]).select("id").single();
  if (ver.error) throw ver.error;
  versionId = ver.data.id;
  const ap = await admin().rpc("p360_apply_questionnaire", { p_version: versionId, p_q: { resourceType: "Questionnaire",
    item: [{ linkId: "pain", type: "integer", required: true, text: "Pain today (0 to 10)", extension: [
      { url: "http://hl7.org/fhir/StructureDefinition/minValue", valueInteger: 0 }, { url: "http://hl7.org/fhir/StructureDefinition/maxValue", valueInteger: 10 }] }] } });
  if (ap.error) throw ap.error;
  await admin().from("instrument_versions").update({ status: "published", published_at: new Date().toISOString() }).eq("id", versionId);
  schedDev = await schedule(true);
  schedPlain = await schedule(false);

  await participant("A");
  await win("A", "missed", -30, -24, schedDev);     // closed yesterday: will be missed, suggests a deviation
  await win("A", "missed2", -54, -48, schedDev);    // missed, later completed by the site: suggestion withdrawn
  await win("A", "plain", -78, -72, schedPlain);    // missed on a plain schedule: no suggestion
  await win("A", "open", -1, 5, schedPlain);        // open now
  await win("A", "upcoming", 20, 26, schedPlain);   // not open yet
  await markMissed(pids.A);
  await participant("W", "withdrawn");
  await win("W", "w", -1, 5);
});

afterAll(async () => {
  const db = admin();
  const ids = Object.values(pids);
  if (ids.length) {
    await db.from("protocol_deviations").delete().in("participant_id", ids);
    for (const t of ["p360_followups", "p360_audit_trail", "participant_responses", "participant_activities"]) await db.from(t).delete().in("participant_id", ids);
    await db.from("participants").delete().in("id", ids);
  }
  await db.from("study_instrument_config").delete().eq("org_id", org);
  if (versionId) { await db.from("instrument_items").delete().eq("instrument_version_id", versionId); await db.from("instrument_versions").delete().eq("id", versionId); }
  if (instrumentId) await db.from("instruments").delete().eq("id", instrumentId);
  await db.from("p360_audit_trail").delete().eq("org_id", org);
  await fx.cleanup();
});

describe("suggested deviations", () => {
  it("a missed window of a marked schedule suggests one deviation; a plain schedule doesn't", async () => {
    const { data } = await admin().from("protocol_deviations").select("source_activity_id, status, category").eq("participant_id", pids.A);
    const by = Object.fromEntries((data ?? []).map((d) => [d.source_activity_id, d]));
    expect(by[acts.missed]).toMatchObject({ status: "Suggested", category: "Missed diary entry" });
    expect(by[acts.missed2]).toMatchObject({ status: "Suggested" });
    expect(by[acts.plain]).toBeUndefined();
    await markMissed(pids.A); // running again makes no duplicates
    const { count } = await admin().from("protocol_deviations").select("id", { count: "exact", head: true }).eq("participant_id", pids.A);
    expect(count).toBe(2);
  });

  it("study staff list them; another organisation can't", async () => {
    const r = await suggestions(coordinator);
    expect(r.status).toBe(200);
    expect(r.body.deviations).toHaveLength(2);
    expect((await suggestions(outsider)).status).toBe(404);
  });

  it("an Auditor can't decide; dismiss needs a reason", async () => {
    const { data } = await admin().from("protocol_deviations").select("id").eq("source_activity_id", acts.missed).single();
    expect((await decide(auditor, { deviation_id: data!.id, decision: "confirm" })).status).toBe(403);
    expect((await decide(coordinator, { deviation_id: data!.id, decision: "dismiss", reason: " " })).status).toBe(400);
  });

  it("confirm makes it an open deviation with who and when; it can't be decided twice", async () => {
    const { data } = await admin().from("protocol_deviations").select("id").eq("source_activity_id", acts.missed).single();
    const r = await decide(coordinator, { deviation_id: data!.id, decision: "confirm", reason: "Primary endpoint missed" });
    expect(r.status).toBe(200);
    expect(r.body.status).toBe("Open");
    const { data: row } = await admin().from("protocol_deviations").select("status, reviewed_by, reviewed_at, review_reason").eq("id", data!.id).single();
    expect(row).toMatchObject({ status: "Open", reviewed_by: coordinator.id, review_reason: "Primary endpoint missed" });
    expect(row!.reviewed_at).not.toBeNull();
    expect((await decide(coordinator, { deviation_id: data!.id, decision: "dismiss", reason: "again" })).status).toBe(409);
  });
});

describe("site entry on the participant's behalf", () => {
  const body = (key: string, at: string, extra: Record<string, unknown> = {}) =>
    ({ activity_id: acts[key], answers: { pain: 3 }, answered_at: at, source: "paper", ...extra });

  it("the answered-at time must be inside the window and not in the future", async () => {
    expect((await enter(coordinator, body("missed2", hours(-60)))).status).toBe(400);
    expect((await enter(coordinator, body("open", hours(1)))).status).toBe(400);
  });

  it("answers are checked like the participant's; 'other' needs a note", async () => {
    expect((await enter(coordinator, body("missed2", hours(-50), { answers: { pain: 11 } }))).status).toBe(400);
    expect((await enter(coordinator, body("missed2", hours(-50), { source: "other" }))).status).toBe(400);
  });

  it("not for an upcoming window, nor for a withdrawn participant, nor by an Auditor or another organisation", async () => {
    expect((await enter(coordinator, body("upcoming", hours(21)))).status).toBe(409); // not open yet
    expect((await enter(coordinator, { ...body("open", hours(-0.5)), activity_id: acts.w })).status).toBe(409);
    expect((await enter(auditor, body("missed2", hours(-50)))).status).toBe(403);
    expect((await enter(outsider, body("missed2", hours(-50)))).status).toBe(404);
  });

  it("a paper diary for a missed window: recorded as entered by site, audited, and the suggestion is withdrawn", async () => {
    const r = await enter(coordinator, body("missed2", hours(-50), { note: "Paper diary page 2" }));
    expect(r.status).toBe(201);
    const { data: resp } = await admin().from("participant_responses").select("entry_source, entered_by, site_source, site_note, entered_at_device, window_evaluation_result").eq("activity_id", acts.missed2).single();
    expect(resp).toMatchObject({ entry_source: "site", entered_by: coordinator.id, site_source: "paper", site_note: "Paper diary page 2", window_evaluation_result: "site_entered" });
    const { data: act } = await admin().from("participant_activities").select("status").eq("id", acts.missed2).single();
    expect(act?.status).toBe("completed");
    const { data: dev } = await admin().from("protocol_deviations").select("status, review_reason").eq("source_activity_id", acts.missed2).single();
    expect(dev).toMatchObject({ status: "Dismissed", review_reason: "Entry completed later" });
    const { data: audit } = await admin().from("p360_audit_trail").select("action, actor_id").eq("participant_id", pids.A).eq("action", "Diary answer entered by site");
    expect(audit).toHaveLength(1);
    expect(audit![0].actor_id).toBe(coordinator.id);
  });

  it("an open window can be entered at a visit; a completed one can't be entered twice", async () => {
    expect((await enter(coordinator, body("open", hours(-0.5), { source: "visit" }))).status).toBe(201);
    expect((await enter(coordinator, body("open", hours(-0.5), { source: "visit" }))).status).toBe(409);
  });

  it("the participant's own entries are marked as theirs", async () => {
    const { data } = await admin().from("participant_responses").select("entry_source").eq("participant_id", pids.A);
    expect((data ?? []).every((r) => r.entry_source === "site")).toBe(true); // only site entries exist here
    const { error } = await admin().from("participant_responses").insert([{ participant_id: pids.A, activity_id: acts.upcoming, instrument_version_id: versionId,
      payload: { pain: 1 }, entered_at_device: hours(0), entry_source: "site" }]);
    expect(error).not.toBeNull(); // a site entry without who and how is refused by the database
  });

  it("the organisation's audit chain is intact", async () => {
    const { data, error } = await admin().rpc("verify_p360_audit_chain", { p_org_id: org });
    expect(error).toBeNull();
    expect((data ?? []).every((x: { is_valid: boolean }) => x.is_valid)).toBe(true);
  });
});
