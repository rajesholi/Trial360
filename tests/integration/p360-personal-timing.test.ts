// Part 58: personal reminder timing (DEV only). Off by default; only an Investigator or PI switches it on, and only
// with reminders on; a participant with 14 days and 5+ answers gets the "ready" email at their usual time, others at
// window start; a done entry is never reminded; the before/after check; audit.
// Requirements (Participant360 URS, docs/participant360/validation/requirements.csv): PTP-48
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, apiRequest, call, type TestUser } from "./fixtures";
import * as reminders from "@/app/api/v1/p360/reminders/route";
import * as personal from "@/app/api/v1/p360/reminders/personal/route";

const fx = new Fixtures();
let org: string;
let study: { id: string; code: string };
let coordinator: TestUser;
let inv: TestUser;
let instrumentId: string;
let versionId: string;
const pids: Record<string, string> = {};
const open: Record<string, string> = {};
const users: TestUser[] = [];

const hours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
const today = () => new Date().toISOString().slice(0, 10);
const setPersonal = (u: TestUser, on: boolean) => call(personal.PUT, { token: u.token, method: "PUT", body: { study_id: study.id, on, reason: "Trial of personal timing" } });
async function check(u: TestUser) {
  const res = await personal.GET(apiRequest(`/api/v1/p360/reminders/personal?study=${study.id}`, { method: "GET", token: u.token }));
  return { status: res.status, body: await res.json() };
}

async function participant(key: string, firstWindowHoursAgo: number) {
  const u = await fx.user(`p58-${key.toLowerCase()}`);
  users.push(u);
  const p = await admin().from("participants").insert([{ org_id: org, study_id: study.id, participant_code: `${key}-${fx.runId}`,
    email: u.email, status: "enrolled", enrolled_at: hours(-firstWindowHoursAgo - 1) }]).select("id").single();
  if (p.error) throw p.error;
  pids[key] = p.data.id;
  const acct = await admin().from("p360_accounts").insert([{ org_id: org, participant_id: p.data.id, auth_user_id: u.id, status: "active", activated_at: hours(-firstWindowHoursAgo) }]);
  if (acct.error) throw acct.error;
  const pref = await admin().from("participant_preferences").insert([{ participant_id: p.data.id, timezone: "UTC" }]);
  if (pref.error) throw pref.error;
  // The first window, long ago (missed), so "14 days in the study" is decided by the data.
  await act(key, -firstWindowHoursAgo, -firstWindowHoursAgo + 2, "missing");
}
async function act(key: string, startH: number, endH: number, status: string, completedH?: number) {
  const a = await admin().from("participant_activities").insert([{ participant_id: pids[key], study_id: study.id, instrument_version_id: versionId,
    activity_type: "diary", status, window_start: hours(startH), window_end: hours(endH),
    completed_at: completedH === undefined ? null : hours(completedH), missing_at: status === "missing" ? hours(endH) : null }]).select("id").single();
  if (a.error) throw a.error;
  return a.data.id as string;
}

beforeAll(async () => {
  org = await fx.org("p58-site", "Site");
  study = await fx.study(org, "p58");
  coordinator = await fx.user("p58-coord", { orgId: org, role: "Site Coordinator" });
  inv = await fx.user("p58-inv", { orgId: org, role: "Investigator" });
  await fx.member(org, study.id, inv, "Investigator");
  const ins = await admin().from("instruments").insert([{ org_id: org, name: `Timing diary ${fx.runId}` }]).select("id").single();
  if (ins.error) throw ins.error;
  instrumentId = ins.data.id;
  const ver = await admin().from("instrument_versions").insert([{ instrument_id: instrumentId, version_label: "1" }]).select("id").single();
  if (ver.error) throw ver.error;
  versionId = ver.data.id;

  // P: 20 days in the study, answered on each of the last 6 days at the same time of day: 1.5 hours from now.
  await participant("P", 20 * 24);
  for (let d = 1; d <= 6; d++) await act("P", -24 * d - 1, -24 * d + 4, "completed", -24 * d + 1.5);
  // Q: only 3 days in the study: no personal time yet.
  await participant("Q", 3 * 24);
  for (let d = 1; d <= 2; d++) await act("Q", -24 * d - 1, -24 * d + 4, "completed", -24 * d + 1.5);
});

afterAll(async () => {
  const db = admin();
  const ids = Object.values(pids);
  await db.from("participant_notifications").delete().in("participant_id", ids);
  await db.from("participant_preferences").delete().in("participant_id", ids);
  await db.from("p360_study_settings").delete().eq("study_id", study.id);
  for (const t of ["p360_audit_trail", "p360_accounts", "participant_responses", "participant_activities"]) await db.from(t).delete().in("participant_id", ids);
  await db.from("participants").delete().in("id", ids);
  await db.from("instrument_versions").delete().eq("id", versionId);
  await db.from("instruments").delete().eq("id", instrumentId);
  await db.from("p360_audit_trail").delete().eq("org_id", org);
  await fx.cleanup();
});

describe("personal reminder timing", () => {
  it("is off by default and can't be switched on while reminders are off", async () => {
    expect((await check(inv)).body.on).toBe(false);
    expect((await setPersonal(inv, true)).status).toBe(409);
  });

  it("only an Investigator or PI switches it on, and it is audited", async () => {
    const rem = await call(reminders.PUT, { token: inv.token, method: "PUT", body: { study_id: study.id, on: true, before_close_hours: 2,
      quiet_start: "00:00", quiet_end: "00:00", daily_limit: 3, approval_ref: "IRB-58", approval_date: today() } });
    expect(rem.status).toBe(200);
    expect((await setPersonal(coordinator, true)).status).toBe(403);
    const r = await setPersonal(inv, true);
    expect(r.status).toBe(200);
    expect(r.body.on).toBe(true);
    const { data } = await admin().from("p360_audit_trail").select("detail").eq("org_id", org).eq("action", "Personal reminder timing switched on");
    expect(data?.[0]?.detail).toMatchObject({ to: true, reason: "Trial of personal timing" });
  });

  it("sends the 'ready' email at the participant's usual time, or at window start without enough history", async () => {
    open.P = await act("P", -0.2, 6, "scheduled");
    open.Q = await act("Q", -0.2, 6, "scheduled");
    // Windows that opened before reminders were switched on get no "ready" email (Part 52): switch-on moved back 1 hour.
    expect((await admin().from("p360_study_settings").update({ reminders_on_at: hours(-1) }).eq("study_id", study.id)).error).toBeNull();
    expect((await admin().rpc("p360_queue_reminders")).error).toBeNull();
    const { data } = await admin().from("participant_notifications").select("activity_id, kind, scheduled_for, personal_timing, status")
      .in("activity_id", [open.P, open.Q]).eq("kind", "ready");
    const p = data!.find((x) => x.activity_id === open.P)!;
    const q = data!.find((x) => x.activity_id === open.Q)!;
    expect(p.personal_timing).toBe(true);
    expect(Math.abs(new Date(p.scheduled_for).getTime() - (Date.now() + 1.5 * 3_600_000))).toBeLessThan(5 * 60_000);
    expect(q.personal_timing).toBe(false);
    expect(Math.abs(new Date(q.scheduled_for).getTime() - Date.now())).toBeLessThan(5 * 60_000);
  });

  it("an entry done before the usual time gets no reminder", async () => {
    const r = await admin().from("participant_responses").insert([{ participant_id: pids.P, activity_id: open.P, instrument_version_id: versionId,
      payload: {}, entered_at_device: hours(0), received_at_server: hours(0) }]);
    expect(r.error).toBeNull();
    const block = await admin().rpc("p360_reminder_block", { p_activity: open.P });
    expect(block.data).toBe("entry done or closed");
  });

  it("the check compares on-time completion before and since, and says when there is not enough data", async () => {
    const r = await check(coordinator);
    expect(r.status).toBe(200);
    expect(r.body.before.closed).toBeGreaterThanOrEqual(8);
    expect(r.body.before.completed).toBe(8);
    expect(r.body.after.closed).toBe(0);
    expect(r.body.verdict).toBe("not_enough_data");
  });
});
