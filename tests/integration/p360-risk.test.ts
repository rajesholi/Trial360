// Part 55: Participant360 "at risk" flag from rules (DEV only). Each signal on its own, the levels, participants who
// are no longer taking part, and organisation isolation.
// Requirements (Participant360 URS, docs/participant360/validation/requirements.csv): PTP-47
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, apiRequest, type TestUser } from "./fixtures";
import * as followups from "@/app/api/v1/p360/followups/route";

const fx = new Fixtures();
let org: string;
let otherOrg: string;
let study: { id: string; code: string };
let coordinator: TestUser;
let outsider: TestUser;
let instrumentId: string;
let versionId: string;
let ruleId: string;
const pids: Record<string, string> = {};

const days = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();
async function overview(u: TestUser) {
  const res = await followups.GET(apiRequest(`/api/v1/p360/followups?study=${study.id}`, { method: "GET", token: u.token }));
  return { status: res.status, body: await res.json() };
}
type Row = { participant_id: string; risk_level: string; risk_score: number; risk_reasons: { code: string; points: number }[] };
const rowOf = (body: { participants: Row[] }, code: string) => body.participants.find((p) => p.participant_id === pids[code])!;

async function participant(code: string, status = "enrolled") {
  const { data, error } = await admin().from("participants").insert([{ org_id: org, study_id: study.id, participant_code: `${code}-${fx.runId}`,
    email: `p55-${code.toLowerCase()}-${fx.runId}@example.test`, status, enrolled_at: days(-30) }]).select("id").single();
  if (error) throw error;
  pids[code] = data.id;
}
/** A 6-hour window starting `day` days from now; a completed one is answered `frac` of the way through it. */
async function win(code: string, day: number, status: "missing" | "completed", frac = 0.2) {
  const end = day + 0.25;
  const doneAt = day + 0.25 * frac;
  const { data, error } = await admin().from("participant_activities").insert([{ participant_id: pids[code], study_id: study.id,
    instrument_version_id: versionId, activity_type: "diary", status, window_start: days(day), window_end: days(end),
    missing_at: status === "missing" ? days(end + 0.01) : null, completed_at: status === "completed" ? days(doneAt) : null }]).select("id").single();
  if (error) throw error;
  if (status === "completed") {
    const r = await admin().from("participant_responses").insert([{ participant_id: pids[code], activity_id: data.id, instrument_version_id: versionId,
      payload: { ok: true }, entered_at_device: days(doneAt), received_at_server: days(doneAt), submitted_offline: false }]).select("id").single();
    if (r.error) throw r.error;
    return r.data.id as string;
  }
  return data.id as string;
}

beforeAll(async () => {
  org = await fx.org("p55-site", "Site");
  otherOrg = await fx.org("p55-other", "Site");
  study = await fx.study(org, "p55");
  coordinator = await fx.user("p55-coord", { orgId: org, role: "Site Coordinator" });
  outsider = await fx.user("p55-out", { orgId: otherOrg, role: "Site Coordinator" });
  const ins = await admin().from("instruments").insert([{ org_id: org, name: `Risk diary ${fx.runId}` }]).select("id").single();
  if (ins.error) throw ins.error;
  instrumentId = ins.data.id;
  const ver = await admin().from("instrument_versions").insert([{ instrument_id: instrumentId, version_label: "1" }]).select("id").single();
  if (ver.error) throw ver.error;
  versionId = ver.data.id;
  const ap = await admin().rpc("p360_apply_questionnaire", { p_version: versionId, p_q: { resourceType: "Questionnaire",
    item: [{ linkId: "ok", type: "boolean", required: true, text: "Did you take your medicine?" }] } });
  if (ap.error) throw ap.error;
  await admin().from("instrument_versions").update({ status: "published", published_at: new Date().toISOString() }).eq("id", versionId);
  const rule = await admin().from("p360_alert_rules").insert([{ org_id: org, study_id: study.id, instrument_version_id: versionId, link_id: "ok",
    operator: "=", value: 0, level: "urgent", label: "Test rule", add_reason: "Part 55 test", created_by: coordinator.id }]).select("id").single();
  if (rule.error) throw rule.error;
  ruleId = rule.data.id;

  // A: 1 done then 3 missed: missed in a row 3 (3) + 1 of 4 completed (2) = 5, At risk.
  await participant("A");
  await win("A", -6, "completed"); await win("A", -5, "missing"); await win("A", -4, "missing"); await win("A", -3, "missing");
  // B: 7 done then 2 missed: missed in a row 2 (2), 7 of 9 completed (no points) = 2, Watch.
  await participant("B");
  for (let d = -11; d <= -5; d++) await win("B", d, "completed");
  await win("B", -3, "missing"); await win("B", -2, "missing");
  // C: answered early the week before, late this week (1) + 2 alerts in 14 days (1) = 2, Watch.
  await participant("C");
  await win("C", -11, "completed", 0.1); await win("C", -10, "completed", 0.1);
  const r1 = await win("C", -3, "completed", 0.9); const r2 = await win("C", -2, "completed", 0.9);
  for (const r of [r1, r2]) {
    const a = await admin().from("p360_alerts").insert([{ org_id: org, study_id: study.id, participant_id: pids.C, response_id: r, rule_id: ruleId,
      level: "urgent", label: "Test rule", due_at: days(1) }]);
    if (a.error) throw a.error;
  }
  // D: active account not seen for 20 days, a window closed 2 days ago: no sync (2) = 2, Watch.
  await participant("D");
  await win("D", -2, "missing");
  const acc = await admin().from("p360_accounts").insert([{ org_id: org, participant_id: pids.D, status: "active", activated_at: days(-25), last_seen_at: days(-20) }]);
  if (acc.error) throw acc.error;
  // E: 2 correction requests (1) only = 1, no level but the reason is listed.
  await participant("E");
  // One pending request per answer is allowed, so two answers.
  const eAnswers = [await win("E", -4, "completed"), await win("E", -3, "completed")];
  for (const e1 of eAnswers) {
    const c = await admin().from("participant_response_corrections").insert([{ original_response_id: e1,
      org_id: org, study_id: study.id, participant_id: pids.E, corrected_payload: { ok: false }, reason: "Test correction", actor_type: "participant" }]);
    if (c.error) throw c.error;
  }
  // F: withdrawn with 3 missed in a row: no longer taking part, so no level.
  await participant("F", "withdrawn");
  await win("F", -5, "missing"); await win("F", -4, "missing"); await win("F", -3, "missing");
});

afterAll(async () => {
  const db = admin();
  const ids = Object.values(pids);
  if (ids.length) {
    await db.from("p360_alerts").delete().in("participant_id", ids);
    await db.from("participant_response_corrections").delete().in("participant_id", ids);
    await db.from("p360_audit_trail").delete().in("participant_id", ids);
    await db.from("p360_accounts").delete().in("participant_id", ids);
    await db.from("participant_responses").delete().in("participant_id", ids);
    await db.from("participant_activities").delete().in("participant_id", ids);
    await db.from("participants").delete().in("id", ids);
  }
  if (ruleId) await db.from("p360_alert_rules").delete().eq("id", ruleId);
  if (versionId) { await db.from("instrument_items").delete().eq("instrument_version_id", versionId); await db.from("instrument_versions").delete().eq("id", versionId); }
  if (instrumentId) await db.from("instruments").delete().eq("id", instrumentId);
  await db.from("p360_audit_trail").delete().eq("org_id", org);
  await fx.cleanup();
});

describe("at risk flag", () => {
  it("scores missed in a row and low completion as At risk", async () => {
    const r = await overview(coordinator);
    expect(r.status).toBe(200);
    const a = rowOf(r.body, "A");
    expect(a.risk_reasons.map((x) => x.code).sort()).toEqual(["low_completion", "missed_in_row"]);
    expect(a.risk_score).toBe(5);
    expect(a.risk_level).toBe("at_risk");
  });

  it("2 missed in a row alone is Watch", async () => {
    const b = rowOf((await overview(coordinator)).body, "B");
    expect(b.risk_reasons).toEqual([expect.objectContaining({ code: "missed_in_row", points: 2 })]);
    expect(b.risk_level).toBe("watch");
  });

  it("entries getting later and repeated alerts add up to Watch", async () => {
    const c = rowOf((await overview(coordinator)).body, "C");
    expect(c.risk_reasons.map((x) => x.code).sort()).toEqual(["alerts", "getting_later"]);
    expect(c.risk_level).toBe("watch");
  });

  it("no sync in 8 days is Watch", async () => {
    const d = rowOf((await overview(coordinator)).body, "D");
    expect(d.risk_reasons.map((x) => x.code)).toContain("no_sync");
    expect(d.risk_level).toBe("watch");
  });

  it("one point lists the reason but gives no level", async () => {
    const e = rowOf((await overview(coordinator)).body, "E");
    expect(e.risk_reasons.map((x) => x.code)).toEqual(["corrections"]);
    expect(e.risk_score).toBe(1);
    expect(e.risk_level).toBe("none");
  });

  it("a participant no longer taking part gets no level", async () => {
    const f = rowOf((await overview(coordinator)).body, "F");
    expect(f.risk_level).toBe("none");
    expect(f.risk_reasons).toEqual([]);
  });

  it("another organisation can't see the study's risk", async () => {
    const r = await overview(outsider);
    expect(r.status).toBe(404);
    const direct = await outsider.db.rpc("p360_risk", { p_study: study.id });
    expect(direct.error).not.toBeNull();
  });
});
