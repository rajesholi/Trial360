// Part 56: Participant360 AI pre-visit brief (DEV only; the model is a stub, no API credits). AI off by default; only
// an Investigator or PI switches it on and must confirm the AI terms; what is sent has no name, email or free text;
// lines without a real source are dropped; briefs are stored with their input and can't change; isolation; audit.
// Requirements (Participant360 URS, docs/participant360/validation/requirements.csv): PTP-47
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, apiRequest, call, type TestUser } from "./fixtures";
import { setModelRunner, type ModelCall } from "@/lib/api/ai";
import * as briefs from "@/app/api/v1/p360/briefs/route";
import * as aiSettings from "@/app/api/v1/p360/ai-settings/route";

const fx = new Fixtures();
let org: string;
let otherOrg: string;
let study: { id: string; code: string };
let coordinator: TestUser;
let investigator: TestUser;
let outsider: TestUser;
let instrumentId: string;
let versionId: string;
let pid: string;
const windowIds: string[] = [];
const sent: string[] = [];

const days = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();
const setAi = (u: TestUser, body: unknown) => call(aiSettings.PUT, { token: u.token, method: "PUT", body });
const makeBrief = (u: TestUser) => call(briefs.POST, { token: u.token, method: "POST", body: { participant_id: pid } });
async function listBriefs(u: TestUser) {
  const res = await briefs.GET(apiRequest(`/api/v1/p360/briefs?participant=${pid}`, { method: "GET", token: u.token }));
  return { status: res.status, body: await res.json() };
}

beforeAll(async () => {
  org = await fx.org("p56-site", "Site");
  otherOrg = await fx.org("p56-other", "Site");
  study = await fx.study(org, "p56");
  coordinator = await fx.user("p56-coord", { orgId: org, role: "Site Coordinator" });
  investigator = await fx.user("p56-inv", { orgId: org, role: "Investigator" });
  outsider = await fx.user("p56-out", { orgId: otherOrg, role: "Investigator" });
  await fx.member(org, study.id, investigator, "Investigator");
  const ins = await admin().from("instruments").insert([{ org_id: org, name: `Brief diary ${fx.runId}` }]).select("id").single();
  if (ins.error) throw ins.error;
  instrumentId = ins.data.id;
  const ver = await admin().from("instrument_versions").insert([{ instrument_id: instrumentId, version_label: "1" }]).select("id").single();
  if (ver.error) throw ver.error;
  versionId = ver.data.id;
  const ap = await admin().rpc("p360_apply_questionnaire", { p_version: versionId, p_q: { resourceType: "Questionnaire", item: [
    { linkId: "pain", type: "integer", required: true, text: "Worst pain today (0 to 10)" },
    { linkId: "notes", type: "text", required: false, text: "Anything else?" },
  ] } });
  if (ap.error) throw ap.error;
  await admin().from("instrument_versions").update({ status: "published", published_at: new Date().toISOString() }).eq("id", versionId);

  const p = await admin().from("participants").insert([{ org_id: org, study_id: study.id, participant_code: `B-${fx.runId}`, full_name: "Jane Briefson",
    email: `p56-jane-${fx.runId}@example.test`, phone: "+1 555 0100", status: "enrolled", enrolled_at: days(-20) }]).select("id").single();
  if (p.error) throw p.error;
  pid = p.data.id;
  for (const [d, pain] of [[-6, 3], [-3, 7]] as const) {
    const a = await admin().from("participant_activities").insert([{ participant_id: pid, study_id: study.id, instrument_version_id: versionId,
      activity_type: "diary", status: "completed", window_start: days(d), window_end: days(d + 0.25), completed_at: days(d + 0.1) }]).select("id").single();
    if (a.error) throw a.error;
    windowIds.push(a.data.id);
    const r = await admin().from("participant_responses").insert([{ participant_id: pid, activity_id: a.data.id, instrument_version_id: versionId,
      payload: { pain, notes: "My neighbour Jane Briefson drove me" }, entered_at_device: days(d + 0.1), received_at_server: days(d + 0.1) }]);
    if (r.error) throw r.error;
  }
  const m = await admin().from("participant_activities").insert([{ participant_id: pid, study_id: study.id, instrument_version_id: versionId,
    activity_type: "diary", status: "missing", window_start: days(-2), window_end: days(-1.75), missing_at: days(-1.7) }]).select("id").single();
  if (m.error) throw m.error;
  windowIds.push(m.data.id);

  setModelRunner(async <T,>(c: ModelCall<T>) => {
    sent.push(c.text ?? "");
    return { model: "stub-model", output: { lines: [
      { kind: "summary", text: "Completed 2 of 3 entries in the last week.", sources: ["W1", "W2", "W3"] },
      { kind: "change", text: "Worst pain went from 3 to 7.", sources: ["w1", "W2"] },
      { kind: "ask", text: "An invented line with no real source.", sources: ["W99"] },
      { kind: "ask", text: "A line with no sources at all.", sources: [] },
    ] } as T };
  });
});

afterAll(async () => {
  setModelRunner(null);
  const db = admin();
  await db.from("p360_ai_briefs").delete().eq("participant_id", pid);
  await db.from("p360_audit_trail").delete().eq("org_id", org);
  await db.from("participant_responses").delete().eq("participant_id", pid);
  await db.from("participant_activities").delete().eq("participant_id", pid);
  await db.from("participants").delete().eq("id", pid);
  await db.from("p360_ai_settings").delete().eq("org_id", org);
  await db.from("instrument_items").delete().eq("instrument_version_id", versionId);
  await db.from("instrument_versions").delete().eq("id", versionId);
  await db.from("instruments").delete().eq("id", instrumentId);
  await fx.cleanup();
});

describe("AI switch", () => {
  it("is off by default, so no brief can be made and nothing is sent", async () => {
    const r = await makeBrief(investigator);
    expect(r.status).toBe(409);
    expect(sent).toHaveLength(0);
  });

  it("a Site Coordinator can't switch it on", async () => {
    const r = await setAi(coordinator, { on: true, terms_confirmed: true, reason: "Try" });
    expect(r.status).toBe(403);
  });

  it("an Investigator must confirm the AI terms to switch it on, and it is audited", async () => {
    expect((await setAi(investigator, { on: true, reason: "Pilot" })).status).toBe(400);
    const r = await setAi(investigator, { on: true, terms_confirmed: true, reason: "Pilot with demo data" });
    expect(r.status).toBe(200);
    expect(r.body.on).toBe(true);
    const { data } = await admin().from("p360_audit_trail").select("action, detail").eq("org_id", org).eq("action", "ai_brief_on");
    expect(data?.[0]?.detail).toMatchObject({ to: true, terms_confirmed: true, reason: "Pilot with demo data" });
  });
});

describe("pre-visit brief", () => {
  it("sends only codes and coded answers: no name, email, phone or free text", async () => {
    const r = await makeBrief(coordinator);
    expect(r.status).toBe(201);
    expect(sent).toHaveLength(1);
    const text = sent[0];
    expect(text).toContain(`B-${fx.runId}`);
    expect(text).toContain("Worst pain today");
    for (const bad of ["Jane", "Briefson", "example.test", "555", "neighbour"]) expect(text).not.toContain(bad);
    expect(text).toContain("[free text, not sent]");
    // No real dates: days relative to today only.
    expect(text).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });

  it("keeps only lines with a real source and links each to its window", async () => {
    const { body } = await listBriefs(coordinator);
    const b = body.briefs[0];
    expect(b.lines.map((l: { text: string }) => l.text)).toEqual(["Completed 2 of 3 entries in the last week.", "Worst pain went from 3 to 7."]);
    expect(b.lines[1].sources).toEqual(["W1", "W2"]);
    expect(b.dropped_lines).toBe(2);
    expect(b.model).toBe("stub-model");
    expect(Object.values(b.refs).map((x) => (x as { id: string }).id).sort()).toEqual([...windowIds].sort());
  });

  it("stores the exact input with the brief, and a brief can't be changed", async () => {
    const { data } = await admin().from("p360_ai_briefs").select("id, input, requested_by").eq("participant_id", pid).single();
    expect(JSON.stringify(data!.input, null, 1)).toBe(sent[0]);
    expect(data!.requested_by).toBe(coordinator.id);
    const upd = await admin().from("p360_ai_briefs").update({ lines: [] }).eq("id", data!.id);
    expect(upd.error).not.toBeNull();
    const asUser = await coordinator.db.from("p360_ai_briefs").update({ lines: [] }).eq("id", data!.id).select();
    expect(asUser.data ?? []).toHaveLength(0);
  });

  it("the AI writes no participant data", async () => {
    const { count } = await admin().from("participant_responses").select("id", { count: "exact", head: true }).eq("participant_id", pid);
    expect(count).toBe(2);
  });

  it("another organisation can't make or read briefs", async () => {
    expect((await makeBrief(outsider)).status).toBe(404);
    const r = await listBriefs(outsider);
    expect(r.body.briefs ?? []).toHaveLength(0);
  });

  it("switched off: no new brief, past briefs still readable", async () => {
    expect((await setAi(investigator, { on: false, reason: "Pilot over" })).status).toBe(200);
    expect((await makeBrief(coordinator)).status).toBe(409);
    expect((await listBriefs(coordinator)).body.briefs).toHaveLength(1);
  });
});
