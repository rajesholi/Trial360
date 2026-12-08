// Part 51: corrections as data change requests (DEV only). Participant within the time limit only, staff need a source
// note (and a late reason after the limit), answers checked, one pending per entry, Investigator decides but not their
// own, reject needs a reason, original never changes, answers in force, safety alert on an approved correction.
// Requirements (Participant360 URS, docs/participant360/validation/requirements.csv): PTP-04, PTP-26, PTP-30, PTP-31, PTP-32, PTP-41, PTP-42
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, apiRequest, call, type TestUser } from "./fixtures";
import * as route from "@/app/api/v1/p360/corrections/route";

const fx = new Fixtures();
let org: string;
let otherOrg: string;
let study: { id: string; code: string };
let coordinator: TestUser;
let inv1: TestUser;
let inv2: TestUser;
let outsider: TestUser;
let patient: TestUser;
let instrumentId: string;
let versionId: string;
let pid: string;
const resp: Record<string, string> = {};
const days = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();
const today = () => new Date().toISOString().slice(0, 10);

const raise = (u: TestUser, body: Record<string, unknown>) => call(route.POST, { token: u.token, method: "POST", body: { noticed_on: today(), reason: "Tapped the wrong number", ...body } });
const decide = (u: TestUser, body: unknown) => call(route.PUT, { token: u.token, method: "PUT", body });
async function list(u: TestUser, q = `?study=${study.id}`) {
  const res = await route.GET(apiRequest(`/api/v1/p360/corrections${q}`, { method: "GET", token: u.token }));
  return { status: res.status, body: await res.json() };
}
async function response(key: string, payload: Record<string, unknown>, receivedDaysAgo: number) {
  const a = await admin().from("participant_activities").insert([{ participant_id: pid, study_id: study.id, instrument_version_id: versionId,
    activity_type: "diary", status: "completed", window_start: days(-receivedDaysAgo - 0.1), window_end: days(-receivedDaysAgo + 0.1) }]).select("id").single();
  if (a.error) throw a.error;
  const r = await admin().from("participant_responses").insert([{ participant_id: pid, activity_id: a.data.id, instrument_version_id: versionId,
    payload, entered_at_device: days(-receivedDaysAgo), received_at_server: days(-receivedDaysAgo) }]).select("id").single();
  if (r.error) throw r.error;
  resp[key] = r.data.id;
  // The database stamps received_at_server on insert (server time); move it back to simulate an older entry.
  const u = await admin().from("participant_responses").update({ received_at_server: days(-receivedDaysAgo) }).eq("id", r.data.id);
  if (u.error) throw u.error;
}

beforeAll(async () => {
  org = await fx.org("p51-site", "Site");
  otherOrg = await fx.org("p51-other", "Site");
  study = await fx.study(org, "p51");
  coordinator = await fx.user("p51-coord", { orgId: org, role: "Site Coordinator" });
  inv1 = await fx.user("p51-inv1", { orgId: org, role: "Investigator" });
  inv2 = await fx.user("p51-inv2", { orgId: org, role: "Investigator" });
  outsider = await fx.user("p51-out", { orgId: otherOrg, role: "Site Coordinator" });
  patient = await fx.user("p51-patient");
  await fx.member(org, study.id, inv1, "Investigator");
  await fx.member(org, study.id, inv2, "Investigator");
  const ins = await admin().from("instruments").insert([{ org_id: org, name: `Pain diary ${fx.runId}` }]).select("id").single();
  if (ins.error) throw ins.error;
  instrumentId = ins.data.id;
  // Part 57: a 60-day view period, so entries past the correction limit are still listed (the limit is tested here).
  const ver = await admin().from("instrument_versions").insert([{ instrument_id: instrumentId, version_label: "1", view_period_days: 60 }]).select("id").single();
  if (ver.error) throw ver.error;
  versionId = ver.data.id;
  const ap = await admin().rpc("p360_apply_questionnaire", { p_version: versionId, p_q: { resourceType: "Questionnaire", item: [
    { linkId: "pain", type: "integer", required: true, text: "Pain today (0 to 10)", extension: [
      { url: "http://hl7.org/fhir/StructureDefinition/minValue", valueInteger: 0 }, { url: "http://hl7.org/fhir/StructureDefinition/maxValue", valueInteger: 10 }] },
    { linkId: "slept", type: "boolean", required: true, text: "Did you sleep well?" }] } });
  if (ap.error) throw ap.error;
  await admin().from("instrument_versions").update({ status: "published", published_at: new Date().toISOString() }).eq("id", versionId);
  const p = await admin().from("participants").insert([{ org_id: org, study_id: study.id, participant_code: `C-${fx.runId}`,
    email: patient.email, status: "enrolled", enrolled_at: days(-30) }]).select("id").single();
  if (p.error) throw p.error;
  pid = p.data.id;
  const acct = await admin().from("p360_accounts").insert([{ org_id: org, participant_id: pid, auth_user_id: patient.id, status: "active", activated_at: days(-29) }]);
  if (acct.error) throw acct.error;
  await response("recent", { pain: 8, slept: true }, 1);
  await response("old", { pain: 2, slept: true }, 10);
  await response("staff", { pain: 3, slept: false }, 2);
  // A safety rule: pain 9 or higher is urgent (Part 50).
  const rule = await admin().from("p360_alert_rules").insert([{ org_id: org, study_id: study.id, instrument_version_id: versionId, link_id: "pain",
    operator: ">=", value: 9, level: "urgent", label: "Severe pain", add_reason: "test", created_by: inv1.id }]);
  if (rule.error) throw rule.error;
});

afterAll(async () => {
  const db = admin();
  const { data: al } = await db.from("p360_alerts").select("id").eq("participant_id", pid);
  if (al?.length) await db.from("p360_notifications").delete().in("alert_id", al.map((a) => a.id));
  await db.from("p360_alerts").delete().eq("participant_id", pid);
  await db.from("p360_alert_rules").delete().eq("study_id", study.id);
  await db.from("participant_response_corrections").delete().eq("participant_id", pid);
  await db.from("p360_study_settings").delete().eq("study_id", study.id);
  for (const t of ["p360_audit_trail", "p360_accounts", "participant_responses", "participant_activities"]) await db.from(t).delete().eq("participant_id", pid);
  await db.from("participants").delete().eq("id", pid);
  if (versionId) { await db.from("instrument_items").delete().eq("instrument_version_id", versionId); await db.from("instrument_versions").delete().eq("id", versionId); }
  if (instrumentId) await db.from("instruments").delete().eq("id", instrumentId);
  await db.from("p360_audit_trail").delete().eq("org_id", org);
  await fx.cleanup();
});

describe("participant reports a mistake", () => {
  it("sees own recent entries; only within the time limit can they report", async () => {
    const r = await list(patient, "");
    expect(r.status).toBe(200);
    const byId = Object.fromEntries(r.body.entries.map((e: { response_id: string }) => [e.response_id, e]));
    expect(byId[resp.recent].can_report).toBe(true);
    expect(byId[resp.old].can_report).toBe(false);
    expect((await raise(patient, { response_id: resp.old, changes: { pain: 3 } })).status).toBe(409);
  });

  it("answers are checked like a new entry, and must actually change", async () => {
    expect((await raise(patient, { response_id: resp.recent, changes: { pain: 11 } })).status).toBe(400);
    expect((await raise(patient, { response_id: resp.recent, changes: { pain: 8 } })).status).toBe(400);
    expect((await raise(patient, { response_id: resp.recent, changes: { nope: 1 } })).status).toBe(400);
  });

  it("raises a request; a second one waits until the first is decided; the original is unchanged", async () => {
    expect((await raise(patient, { response_id: resp.recent, changes: { pain: 9 } })).status).toBe(201);
    expect((await raise(patient, { response_id: resp.recent, changes: { pain: 7 } })).status).toBe(409);
    const { data } = await admin().from("participant_responses").select("payload").eq("id", resp.recent).single();
    expect(data?.payload).toEqual({ pain: 8, slept: true });
  });

  it("can't raise one on someone else's entry, and can't write the table directly", async () => {
    expect((await raise(outsider, { response_id: resp.staff, changes: { pain: 4 }, source_note: "Phone call 10:00 today" })).status).toBe(404);
    const ins = await patient.db.from("participant_response_corrections").insert([{ original_response_id: resp.recent, corrected_payload: {}, reason: "x" }]);
    expect(ins.error).not.toBeNull();
  });
});

describe("staff requests", () => {
  it("need a source note", async () => {
    expect((await raise(coordinator, { response_id: resp.staff, changes: { slept: true } })).status).toBe(400);
  });

  it("past the limit, need a late reason, and are marked late", async () => {
    expect((await raise(coordinator, { response_id: resp.old, changes: { pain: 3 }, source_note: "Phone call with participant, 26 Nov 09:40" })).status).toBe(400);
    const r = await raise(coordinator, { response_id: resp.old, changes: { pain: 3 }, source_note: "Phone call with participant, 26 Nov 09:40", late_reason: "Participant only mentioned it at today's visit" });
    expect(r.status).toBe(201);
    const { data } = await admin().from("participant_response_corrections").select("late, actor_type, source_note").eq("id", r.body.id).single();
    expect(data).toMatchObject({ late: true, actor_type: "staff" });
  });

  it("an Investigator's own request needs another Investigator", async () => {
    const r = await raise(inv1, { response_id: resp.staff, changes: { slept: true }, source_note: "Visit 3 discussion, participant said they slept well" });
    expect(r.status).toBe(201);
    expect((await decide(inv1, { correction_id: r.body.id, decision: "approve" })).status).toBe(403);
    expect((await decide(inv2, { correction_id: r.body.id, decision: "approve" })).status).toBe(200);
  });
});

describe("decisions", () => {
  it("a Coordinator can't decide; reject needs a reason", async () => {
    const l = await list(coordinator);
    const pending = l.body.corrections.find((c: { response_id: string; review_state: string }) => c.response_id === resp.recent && c.review_state === "pending");
    expect((await decide(coordinator, { correction_id: pending.id, decision: "approve" })).status).toBe(403);
    expect((await decide(inv1, { correction_id: pending.id, decision: "reject" })).status).toBe(400);
  });

  it("approval keeps the original, shows the answer in force, and raises the safety alert", async () => {
    const l = await list(inv1);
    expect(l.status).toBe(200);
    const pending = l.body.corrections.find((c: { response_id: string; review_state: string }) => c.response_id === resp.recent && c.review_state === "pending");
    expect(pending.before).toEqual({ pain: 8 });
    expect(pending.changes).toEqual({ pain: 9 });
    expect((await decide(inv1, { correction_id: pending.id, decision: "approve", reason: "Confirmed with participant" })).status).toBe(200);
    expect((await decide(inv2, { correction_id: pending.id, decision: "reject", reason: "late" })).status).toBe(409);
    const { data: orig } = await admin().from("participant_responses").select("payload").eq("id", resp.recent).single();
    expect(orig?.payload).toEqual({ pain: 8, slept: true });
    const mine = await list(patient, "");
    const e = mine.body.entries.find((x: { response_id: string }) => x.response_id === resp.recent);
    expect(e.answers_in_force).toEqual({ pain: 9, slept: true });
    const { data: al } = await admin().from("p360_alerts").select("label").eq("response_id", resp.recent);
    expect(al).toEqual([{ label: "Severe pain" }]);
  });

  it("a decided request can't change; another organisation sees nothing", async () => {
    const { data: c } = await admin().from("participant_response_corrections").select("id").eq("original_response_id", resp.recent).single();
    const upd = await admin().from("participant_response_corrections").update({ reason: "edited" }).eq("id", c!.id);
    expect(upd.error).not.toBeNull();
    expect((await list(outsider)).status).toBe(404);
  });

  it("the time limit is an Investigator's setting", async () => {
    expect((await call(route.PATCH, { token: coordinator.token, method: "PATCH", body: { study_id: study.id, days: 14 } })).status).toBe(403);
    expect((await call(route.PATCH, { token: inv1.token, method: "PATCH", body: { study_id: study.id, days: 14 } })).status).toBe(200);
    const mine = await list(patient, "");
    expect(mine.body.entries.find((x: { response_id: string }) => x.response_id === resp.old).can_report).toBe(false); // pending staff request
  });

  it("the organisation's audit chain is intact", async () => {
    const { data, error } = await admin().rpc("verify_p360_audit_chain", { p_org_id: org });
    expect(error).toBeNull();
    expect((data ?? []).every((x: { is_valid: boolean }) => x.is_valid)).toBe(true);
  });
});
