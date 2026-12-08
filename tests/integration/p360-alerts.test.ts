// Part 50: Participant360 safety alerts (DEV only). Rule boundaries, who may set rules and settings, alert raised on
// save (participant and site entry), acknowledge, close with outcome, escalation to the backup once, the email outbox
// (no answers in the email), organisation isolation and the audit chain.
// Requirements (Participant360 URS, docs/participant360/validation/requirements.csv): PTP-04, PTP-25, PTP-26, PTP-27, PTP-28, PTP-41
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, apiRequest, call, type TestUser } from "./fixtures";
import * as alertsRoute from "@/app/api/v1/p360/alerts/route";
import * as rulesRoute from "@/app/api/v1/p360/alerts/rules/route";
import * as alertRoute from "@/app/api/v1/p360/alerts/[id]/route";
import * as siteEntry from "@/app/api/v1/p360/followups/site-entry/route";
import { alertEmail } from "@/lib/p360/alertMail";

const fx = new Fixtures();
let org: string;
let otherOrg: string;
let study: { id: string; code: string };
let coordinator: TestUser;
let investigator: TestUser;
let backupUser: TestUser;
let outsider: TestUser;
let instrumentId: string;
let versionId: string;
let pid: string;
const hours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();

async function list(u: TestUser) {
  const res = await alertsRoute.GET(apiRequest(`/api/v1/p360/alerts?study=${study.id}`, { method: "GET", token: u.token }));
  return { status: res.status, body: await res.json() };
}
const addRule = (u: TestUser, b: Record<string, unknown>) => call(rulesRoute.POST, { token: u.token, method: "POST",
  body: { study_id: study.id, instrument_version_id: versionId, level: "urgent", label: "Severe pain", reason: "Protocol 8.3", ...b } });
const work = (u: TestUser, id: string, body: unknown) => call(alertRoute.POST, { token: u.token, method: "POST", body, params: { id } });

/** A window and a participant's answer saved through the database path the portal uses (service role stands in). */
async function answer(payload: Record<string, unknown>) {
  const w = await admin().from("participant_activities").insert([{ participant_id: pid, study_id: study.id, instrument_version_id: versionId,
    activity_type: "diary", status: "scheduled", window_start: hours(-1), window_end: hours(5) }]).select("id").single();
  if (w.error) throw w.error;
  const r = await admin().from("participant_responses").insert([{ participant_id: pid, activity_id: w.data.id, instrument_version_id: versionId,
    payload, entered_at_device: hours(0) }]).select("id").single();
  if (r.error) throw r.error;
  const { data } = await admin().from("p360_alerts").select("id, level, label, rule_id").eq("response_id", r.data.id);
  return { activity: w.data.id as string, response: r.data.id as string, alerts: data ?? [] };
}

beforeAll(async () => {
  org = await fx.org("p50-site", "Site");
  otherOrg = await fx.org("p50-other", "Site");
  study = await fx.study(org, "p50");
  coordinator = await fx.user("p50-coord", { orgId: org, role: "Site Coordinator" });
  investigator = await fx.user("p50-inv", { orgId: org, role: "Investigator" });
  await fx.member(org, study.id, investigator, "Investigator"); // Investigators see a study through membership
  backupUser = await fx.user("p50-backup", { orgId: org, role: "Site Coordinator" });
  outsider = await fx.user("p50-out", { orgId: otherOrg, role: "Site Coordinator" });
  const ins = await admin().from("instruments").insert([{ org_id: org, name: `Symptom diary ${fx.runId}` }]).select("id").single();
  if (ins.error) throw ins.error;
  instrumentId = ins.data.id;
  const ver = await admin().from("instrument_versions").insert([{ instrument_id: instrumentId, version_label: "1" }]).select("id").single();
  if (ver.error) throw ver.error;
  versionId = ver.data.id;
  const ap = await admin().rpc("p360_apply_questionnaire", { p_version: versionId, p_q: { resourceType: "Questionnaire", item: [
    { linkId: "pain", type: "integer", required: true, text: "Pain today (0 to 10)", extension: [
      { url: "http://hl7.org/fhir/StructureDefinition/minValue", valueInteger: 0 }, { url: "http://hl7.org/fhir/StructureDefinition/maxValue", valueInteger: 10 }] },
    { linkId: "harm", type: "boolean", required: true, text: "Thoughts of harming yourself?" },
    { linkId: "mood", type: "choice", required: true, text: "Mood", answerOption: [
      { valueCoding: { code: "good", display: "Good" } }, { valueCoding: { code: "low", display: "Low" } }] },
    { linkId: "why", type: "integer", required: false, text: "If low, how low (0 to 10)?", enableWhen: [{ question: "mood", operator: "=", answerCoding: { code: "low" } }] },
  ] } });
  if (ap.error) throw ap.error;
  await admin().from("instrument_versions").update({ status: "published", published_at: new Date().toISOString() }).eq("id", versionId);
  const p = await admin().from("participants").insert([{ org_id: org, study_id: study.id, participant_code: `AL-${fx.runId}`,
    email: `p50-${fx.runId}@example.test`, status: "enrolled", enrolled_at: hours(-48) }]).select("id").single();
  if (p.error) throw p.error;
  pid = p.data.id;
});

afterAll(async () => {
  const db = admin();
  const { data: al } = await db.from("p360_alerts").select("id").eq("participant_id", pid);
  const ids = (al ?? []).map((a) => a.id);
  if (ids.length) await db.from("p360_notifications").delete().in("alert_id", ids);
  await db.from("p360_alerts").delete().eq("participant_id", pid);
  await db.from("p360_alert_rules").delete().eq("study_id", study.id);
  await db.from("p360_alert_settings").delete().eq("study_id", study.id);
  for (const t of ["p360_audit_trail", "participant_responses", "participant_activities"]) await db.from(t).delete().eq("participant_id", pid);
  await db.from("participants").delete().eq("id", pid);
  if (versionId) { await db.from("instrument_items").delete().eq("instrument_version_id", versionId); await db.from("instrument_versions").delete().eq("id", versionId); }
  if (instrumentId) await db.from("instruments").delete().eq("id", instrumentId);
  await db.from("p360_audit_trail").delete().eq("org_id", org);
  await fx.cleanup();
});

describe("settings and rules", () => {
  it("only an Investigator or PI sets them", async () => {
    expect((await addRule(coordinator, { link_id: "pain", operator: ">=", value: 8 })).status).toBe(403);
    const s = await call(alertsRoute.PUT, { token: coordinator.token, method: "PUT", body: { study_id: study.id, owner_id: coordinator.id, backup_id: null, escalate_hours: 4, close_hours: 24 } });
    expect(s.status).toBe(403);
  });

  it("a rule must suit the question", async () => {
    expect((await addRule(investigator, { link_id: "pain", operator: ">=", value: "high" })).status).toBe(400);
    expect((await addRule(investigator, { link_id: "harm", operator: ">=", value: true })).status).toBe(400);
    expect((await addRule(investigator, { link_id: "mood", operator: "=", value: "awful" })).status).toBe(400);
  });

  it("the PI sets owner, backup and hours, and adds rules", async () => {
    const s = await call(alertsRoute.PUT, { token: investigator.token, method: "PUT", body: { study_id: study.id, owner_id: coordinator.id, backup_id: backupUser.id, escalate_hours: 2, close_hours: 24 } });
    expect(s.status).toBe(200);
    expect((await addRule(investigator, { link_id: "pain", operator: ">=", value: 8 })).status).toBe(201);
    expect((await addRule(investigator, { link_id: "harm", operator: "=", value: true, label: "Self-harm thoughts" })).status).toBe(201);
    expect((await addRule(investigator, { link_id: "why", operator: "<=", value: 2, level: "review", label: "Very low mood" })).status).toBe(201);
  });
});

describe("alerts raised when an answer is saved", () => {
  it("boundaries: 8 meets '8 or higher', 7 doesn't", async () => {
    expect((await answer({ pain: 7, harm: false, mood: "good" })).alerts).toHaveLength(0);
    const hit = await answer({ pain: 8, harm: false, mood: "good" });
    expect(hit.alerts).toHaveLength(1);
    expect(hit.alerts[0]).toMatchObject({ level: "urgent", label: "Severe pain" });
  });

  it("yes/no rule, and two rules met by one answer give two alerts", async () => {
    expect((await answer({ pain: 9, harm: true, mood: "good" })).alerts).toHaveLength(2);
  });

  it("a hidden question with no answer never matches", async () => {
    expect((await answer({ pain: 1, harm: false, mood: "good" })).alerts).toHaveLength(0);
    expect((await answer({ pain: 1, harm: false, mood: "low", why: 2 })).alerts).toHaveLength(1);
  });

  it("an answer typed in by the site raises alerts too", async () => {
    const w = await admin().from("participant_activities").insert([{ participant_id: pid, study_id: study.id, instrument_version_id: versionId,
      activity_type: "diary", status: "scheduled", window_start: hours(-1), window_end: hours(5) }]).select("id").single();
    const r = await call(siteEntry.POST, { token: coordinator.token, method: "POST", body: { activity_id: w.data!.id,
      answers: { pain: 10, harm: false, mood: "good" }, answered_at: hours(-0.5), source: "phone" } });
    expect(r.status).toBe(201);
    const { data: resp } = await admin().from("participant_responses").select("id").eq("activity_id", w.data!.id).single();
    const { count } = await admin().from("p360_alerts").select("id", { count: "exact", head: true }).eq("response_id", resp!.id);
    expect(count).toBe(1);
  });

  it("the owner is emailed once per alert; the email has no answers", async () => {
    const { data: al } = await admin().from("p360_alerts").select("id").eq("participant_id", pid);
    const { data: n } = await admin().from("p360_notifications").select("alert_id, kind, recipient_email").in("alert_id", (al ?? []).map((a) => a.id));
    expect((n ?? []).every((x) => x.kind === "new" && x.recipient_email === coordinator.email.toLowerCase())).toBe(true);
    expect(n).toHaveLength((al ?? []).length);
    const mail = alertEmail({ kind: "new", study_code: "S1", participant_code: "P-1", level: "urgent", due_at: hours(24) });
    expect(mail.html).not.toMatch(/pain|harm|mood|answer was/i); // the email function is never given the answers
    expect(mail.html).toContain("P-1");
  });
});

describe("working an alert", () => {
  it("staff see open alerts with the answer; another organisation can't", async () => {
    const r = await list(coordinator);
    expect(r.status).toBe(200);
    expect(r.body.alerts.length).toBeGreaterThanOrEqual(5);
    expect(r.body.alerts.find((a: { label: string; answer: unknown }) => a.label === "Severe pain").answer).toBeGreaterThanOrEqual(8);
    expect((await list(outsider)).status).toBe(404);
  });

  it("acknowledge once; close needs an outcome and a note; a closed alert can't change", async () => {
    const { data: a } = await admin().from("p360_alerts").select("id").eq("participant_id", pid).eq("label", "Self-harm thoughts").single();
    expect((await work(coordinator, a!.id, { action: "acknowledge" })).status).toBe(200);
    expect((await work(coordinator, a!.id, { action: "acknowledge" })).status).toBe(409);
    expect((await work(coordinator, a!.id, { action: "close", outcome: "advice" })).status).toBe(400);
    expect((await work(coordinator, a!.id, { action: "close", outcome: "advice", note: "Called, crisis line given, PI informed" })).status).toBe(200);
    const { data: row } = await admin().from("p360_alerts").select("closed_by, outcome, acknowledged_by").eq("id", a!.id).single();
    expect(row).toMatchObject({ closed_by: coordinator.id, outcome: "advice", acknowledged_by: coordinator.id });
    expect((await work(coordinator, a!.id, { action: "close", outcome: "other", note: "again" })).status).toBe(409);
  });

  it("unacknowledged alerts escalate after the set hours, once, to backup and owner", async () => {
    // Settings say escalate after 2 hours: the fresh alerts are too young.
    const n0 = await admin().rpc("p360_escalate_alerts");
    expect(n0.error).toBeNull();
    expect(n0.data).toBe(0);
    // An alert raised 3 hours ago (inserted with its time; alerts can't be edited later).
    const { data: rule } = await admin().from("p360_alert_rules").select("id").eq("study_id", study.id).eq("label", "Severe pain").single();
    const old = await answer({ pain: 2, harm: false, mood: "good" });
    const ins = await admin().from("p360_alerts").insert([{ org_id: org, study_id: study.id, participant_id: pid, response_id: old.response,
      rule_id: rule!.id, level: "urgent", label: "Severe pain", created_at: hours(-3), due_at: hours(21) }]).select("id").single();
    if (ins.error) throw ins.error;
    const open = ins.data;
    expect((await admin().rpc("p360_escalate_alerts")).data).toBe(1);
    expect((await admin().rpc("p360_escalate_alerts")).data).toBe(0);
    const { data: n } = await admin().from("p360_notifications").select("recipient_email").eq("alert_id", open.id).eq("kind", "escalated");
    expect((n ?? []).map((x) => x.recipient_email).sort()).toEqual([backupUser.email.toLowerCase(), coordinator.email.toLowerCase()].sort());
  });

  it("a Coordinator can't retire a rule; the PI can, with a reason", async () => {
    const { data: r } = await admin().from("p360_alert_rules").select("id").eq("study_id", study.id).eq("label", "Very low mood").single();
    expect((await call(rulesRoute.DELETE, { token: coordinator.token, method: "DELETE", body: { rule_id: r!.id, reason: "not needed" } })).status).toBe(403);
    expect((await call(rulesRoute.DELETE, { token: investigator.token, method: "DELETE", body: { rule_id: r!.id, reason: "Protocol amendment 2" } })).status).toBe(200);
    expect((await answer({ pain: 1, harm: false, mood: "low", why: 0 })).alerts).toHaveLength(0);
  });

  it("the organisation's audit chain is intact", async () => {
    const { data, error } = await admin().rpc("verify_p360_audit_chain", { p_org_id: org });
    expect(error).toBeNull();
    expect((data ?? []).every((x: { is_valid: boolean }) => x.is_valid)).toBe(true);
  });
});
