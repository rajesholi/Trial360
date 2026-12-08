// Part 48: Participant360 site follow-up (DEV only). Queue of missed entries, follow-up rules, the "3 missed in a
// row" PI flag and review, the no-sync flag, the timeline, organisation isolation and the audit chain.
// Requirements (Participant360 URS, docs/participant360/validation/requirements.csv): PTP-04, PTP-19, PTP-20, PTP-21, PTP-22, PTP-41
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, apiRequest, call, type TestUser } from "./fixtures";
import * as followups from "@/app/api/v1/p360/followups/route";
import * as participantRoute from "@/app/api/v1/p360/followups/participants/[id]/route";

const fx = new Fixtures();
let org: string;
let otherOrg: string;
let study: { id: string; code: string };
let coordinator: TestUser;
let investigator: TestUser;
let monitorUser: TestUser;
let outsider: TestUser;
let instrumentId: string;
let versionId: string;
const pids: Record<string, string> = {};
const acts: Record<string, string> = {};

const days = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();
async function callGet(u: TestUser, q: string) {
  const res = await followups.GET(apiRequest(`/api/v1/p360/followups${q}`, { method: "GET", token: u.token }));
  return { status: res.status, body: await res.json() };
}
const post = (u: TestUser, body: unknown) => call(followups.POST, { token: u.token, method: "POST", body });
const timeline = (u: TestUser, id: string) => call(participantRoute.GET, { token: u.token, method: "GET", params: { id } });
const review = (u: TestUser, id: string, note: string) => call(participantRoute.POST, { token: u.token, method: "POST", body: { note }, params: { id } });

async function participant(code: string, status = "enrolled") {
  const { data, error } = await admin().from("participants").insert([{ org_id: org, study_id: study.id, participant_code: `${code}-${fx.runId}`,
    email: `p48-${code.toLowerCase()}-${fx.runId}@example.test`, status, enrolled_at: days(-10) }]).select("id").single();
  if (error) throw error;
  pids[code] = data.id;
  return data.id as string;
}
// Windows inserted directly (the scheduler is tested in Part 47). day = days from now of the window start.
async function win(code: string, key: string, day: number, status: "missing" | "completed" | "scheduled" | "cancelled") {
  const { data, error } = await admin().from("participant_activities").insert([{ participant_id: pids[code], study_id: study.id,
    instrument_version_id: versionId, activity_type: "diary", status, window_start: days(day), window_end: days(day + 0.25),
    missing_at: status === "missing" ? days(day + 0.3) : null, completed_at: status === "completed" ? days(day + 0.1) : null }]).select("id").single();
  if (error) throw error;
  acts[key] = data.id;
  if (status === "completed") {
    const r = await admin().from("participant_responses").insert([{ participant_id: pids[code], activity_id: data.id, instrument_version_id: versionId,
      payload: { ok: true }, entered_at_device: days(day + 0.1), received_at_server: days(day + 0.1), submitted_offline: false }]);
    if (r.error) throw r.error;
  }
  return data.id as string;
}

beforeAll(async () => {
  org = await fx.org("p48-site", "Site");
  otherOrg = await fx.org("p48-other", "Site");
  study = await fx.study(org, "p48");
  coordinator = await fx.user("p48-coord", { orgId: org, role: "Site Coordinator" });
  investigator = await fx.user("p48-inv", { orgId: org, role: "Investigator" });
  monitorUser = await fx.user("p48-aud", { orgId: org, role: "Auditor" });
  outsider = await fx.user("p48-out", { orgId: otherOrg, role: "Site Coordinator" });
  // Site360: Investigators and Auditors see a study through study membership (keyed by the study's id).
  await fx.member(org, study.id, investigator, "Investigator");
  await fx.member(org, study.id, monitorUser, "Auditor");
  const ins = await admin().from("instruments").insert([{ org_id: org, name: `Evening diary ${fx.runId}`, estimated_minutes: 2 }]).select("id").single();
  if (ins.error) throw ins.error;
  instrumentId = ins.data.id;
  const ver = await admin().from("instrument_versions").insert([{ instrument_id: instrumentId, version_label: "1" }]).select("id").single();
  if (ver.error) throw ver.error;
  versionId = ver.data.id;
  const ap = await admin().rpc("p360_apply_questionnaire", { p_version: versionId, p_q: { resourceType: "Questionnaire",
    item: [{ linkId: "ok", type: "boolean", required: true, text: "Did you take your medicine?" }] } });
  if (ap.error) throw ap.error;
  await admin().from("instrument_versions").update({ status: "published", published_at: new Date().toISOString() }).eq("id", versionId);

  // A: done, missed, missed, missed (latest) -> streak 3, PI flag.
  await participant("A");
  await win("A", "A1", -5, "completed"); await win("A", "A2", -4, "missing"); await win("A", "A3", -3, "missing"); await win("A", "A4", -2, "missing");
  // B: missed then done -> streak 0; one missed to follow up. Active account last seen 20 days ago -> no-sync flag.
  await participant("B");
  await win("B", "B1", -4, "missing"); await win("B", "B2", -2, "completed");
  const u = await admin().auth.admin.createUser({ email: `p48-b-login-${fx.runId}@example.test`, password: `Pw-${fx.runId}-123456`, email_confirm: true });
  if (u.error) throw u.error;
  await admin().from("p360_accounts").insert([{ org_id: org, participant_id: pids.B, auth_user_id: u.data.user.id, status: "active", activated_at: days(-20) }]);
  await admin().from("p360_accounts").update({ last_seen_at: days(-20) }).eq("participant_id", pids.B);
  await admin().from("participant_responses").update({ received_at_server: days(-20) }).eq("participant_id", pids.B);
  // W: withdrawn, with a missed window -> not in the queue.
  await participant("W", "withdrawn");
  await win("W", "W1", -3, "missing");
});

afterAll(async () => {
  const db = admin();
  const ids = Object.values(pids);
  if (ids.length) {
    const { data: accts } = await db.from("p360_accounts").select("auth_user_id").in("participant_id", ids);
    await db.from("p360_followups").delete().in("participant_id", ids);
    await db.from("p360_pi_reviews").delete().in("participant_id", ids);
    await db.from("p360_audit_trail").delete().in("participant_id", ids);
    await db.from("p360_accounts").delete().in("participant_id", ids);
    await db.from("participant_responses").delete().in("participant_id", ids);
    await db.from("participant_activities").delete().in("participant_id", ids);
    await db.from("participants").delete().in("id", ids);
    for (const a of accts ?? []) if (a.auth_user_id) await db.auth.admin.deleteUser(a.auth_user_id);
  }
  if (versionId) { await db.from("instrument_items").delete().eq("instrument_version_id", versionId); await db.from("instrument_versions").delete().eq("id", versionId); }
  if (instrumentId) await db.from("instruments").delete().eq("id", instrumentId);
  await db.from("p360_audit_trail").delete().eq("org_id", org);
  await fx.cleanup();
});

describe("overview and queue", () => {
  it("lists missed entries of participants still taking part, oldest first; not withdrawn ones", async () => {
    const r = await callGet(coordinator, `?study=${study.id}`);
    expect(r.status).toBe(200);
    const queued = r.body.queue.map((q: { activity_id: string }) => q.activity_id);
    expect([...queued].sort()).toEqual([acts.A2, acts.A3, acts.A4, acts.B1].sort());
    expect(queued).not.toContain(acts.W1);
    const ends = r.body.queue.map((q: { window_end: string }) => new Date(q.window_end).getTime());
    expect(ends).toEqual([...ends].sort((x, y) => x - y));
  });

  it("flags 3 missed in a row for PI review, and a phone silent for 8+ days", async () => {
    const r = await callGet(coordinator, `?study=${study.id}`);
    const a = r.body.participants.find((p: { participant_id: string }) => p.participant_id === pids.A);
    const b = r.body.participants.find((p: { participant_id: string }) => p.participant_id === pids.B);
    expect(a).toMatchObject({ streak: 3, pi_flag: true, no_sync_flag: false, missed: 3, open_followups: 3, completed: 1, closed: 4 });
    expect(b).toMatchObject({ streak: 0, pi_flag: false, no_sync_flag: true, account_status: "active" });
  });

  it("another organisation sees nothing", async () => {
    const r = await callGet(outsider, `?study=${study.id}`);
    expect(r.status).toBe(404);
    expect((await timeline(outsider, pids.A)).status).toBe(404);
  });
});

describe("recording a follow-up", () => {
  it("needs a reason and contact method; 'other' needs a note", async () => {
    expect((await post(coordinator, { activity_id: acts.A2, reason: "other", contact_method: "phone" })).status).toBe(400);
    expect((await post(coordinator, { activity_id: acts.A2, reason: "forgot", contact_method: "unreachable", note: " " })).status).toBe(400);
    expect((await post(coordinator, { activity_id: acts.A2, contact_method: "phone" })).status).toBe(400);
  });

  it("an Auditor can't record a follow-up", async () => {
    expect((await post(monitorUser, { activity_id: acts.A2, reason: "forgot", contact_method: "phone" })).status).toBe(403);
  });

  it("a coordinator records one; it leaves the queue, the window stays missed, and it is audited", async () => {
    const r = await post(coordinator, { activity_id: acts.A2, reason: "forgot", contact_method: "phone", note: "Called, will set an alarm" });
    expect(r.status).toBe(201);
    const q = await callGet(coordinator, `?study=${study.id}`);
    expect(q.body.queue.map((x: { activity_id: string }) => x.activity_id)).not.toContain(acts.A2);
    const { data: w } = await admin().from("participant_activities").select("status").eq("id", acts.A2).single();
    expect(w?.status).toBe("missing");
    const { data: f } = await admin().from("p360_followups").select("created_by, reason").eq("activity_id", acts.A2).single();
    expect(f).toMatchObject({ created_by: coordinator.id, reason: "forgot" });
    const { data: audit } = await admin().from("p360_audit_trail").select("action, actor_id").eq("participant_id", pids.A).eq("action", "Missed entry followed up");
    expect(audit).toHaveLength(1);
    expect(audit![0].actor_id).toBe(coordinator.id);
  });

  it("only one follow-up per missed entry, and none for a completed one", async () => {
    expect((await post(coordinator, { activity_id: acts.A2, reason: "forgot", contact_method: "phone" })).status).toBe(409);
    expect((await post(coordinator, { activity_id: acts.A1, reason: "forgot", contact_method: "phone" })).status).toBe(409);
  });

  it("follow-ups can't be changed or written directly", async () => {
    const upd = await coordinator.db.from("p360_followups").update({ reason: "other" }).eq("activity_id", acts.A2).select();
    expect(upd.data ?? []).toHaveLength(0);
    const ins = await coordinator.db.from("p360_followups").insert([{ org_id: org, study_id: study.id, participant_id: pids.A, activity_id: acts.A3,
      reason: "forgot", contact_method: "phone", created_by: coordinator.id }]);
    expect(ins.error).not.toBeNull();
  });
});

describe("PI review", () => {
  it("a coordinator can't record it; a note is required", async () => {
    expect((await review(coordinator, pids.A, "Reviewed")).status).toBe(403);
    expect((await review(investigator, pids.A, " ")).status).toBe(400);
  });

  it("an investigator's review clears the flag; a new missed entry brings it back", async () => {
    expect((await review(investigator, pids.A, "Discussed diary burden, continue")).status).toBe(201);
    let r = await callGet(coordinator, `?study=${study.id}`);
    expect(r.body.participants.find((p: { participant_id: string }) => p.participant_id === pids.A).pi_flag).toBe(false);
    // A window marked missed by the server after the review (as the 15-minute job would).
    await win("A", "A5", -0.5, "missing");
    await admin().from("participant_activities").update({ missing_at: new Date().toISOString() }).eq("id", acts.A5);
    r = await callGet(coordinator, `?study=${study.id}`);
    const a = r.body.participants.find((p: { participant_id: string }) => p.participant_id === pids.A);
    expect(a.streak).toBe(4);
    expect(a.pi_flag).toBe(true);
  });
});

describe("timeline", () => {
  it("shows every window with answers, follow-up and reviews", async () => {
    const r = await timeline(coordinator, pids.A);
    expect(r.status).toBe(200);
    expect(r.body.windows).toHaveLength(5);
    const done = r.body.windows.find((w: { id: string }) => w.id === acts.A1);
    expect(done.response.answers).toEqual({ ok: true });
    expect(done.items[0]).toMatchObject({ link_id: "ok", text: "Did you take your medicine?" });
    const fu = r.body.windows.find((w: { id: string }) => w.id === acts.A2);
    expect(fu.followup).toMatchObject({ reason: "forgot", contact_method: "phone", note: "Called, will set an alarm" });
    expect(r.body.reviews).toHaveLength(1);
  });

  it("the organisation's audit chain is intact", async () => {
    const { data, error } = await admin().rpc("verify_p360_audit_chain", { p_org_id: org });
    expect(error).toBeNull();
    expect((data ?? []).every((x: { is_valid: boolean }) => x.is_valid)).toBe(true);
  });
});
