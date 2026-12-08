// Part 52: participant email reminders (DEV only). Off until an Investigator switches them on with an approval
// reference; "ready" at window open and "closing" before close; never after the entry is done, for a participant who
// switched them off or stopped taking part; daily limit; quiet hours; emails carry no study details; staff see status.
// Requirements (Participant360 URS, docs/participant360/validation/requirements.csv): PTP-04, PTP-33, PTP-34, PTP-35, PTP-36, PTP-41
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, apiRequest, call, type TestUser } from "./fixtures";
import * as route from "@/app/api/v1/p360/reminders/route";
import { reminderEmail } from "@/lib/p360/reminderMail";

const fx = new Fixtures();
let org: string;
let otherOrg: string;
let study: { id: string; code: string };
let coordinator: TestUser;
let inv: TestUser;
let outsider: TestUser;
let patient: TestUser;
let instrumentId: string;
let versionId: string;
let pid: string;
const win: Record<string, string> = {};
const hours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
const today = () => new Date().toISOString().slice(0, 10);
const base = { before_close_hours: 2, quiet_start: "00:00", quiet_end: "00:00", daily_limit: 3 };

const put = (u: TestUser, body: Record<string, unknown>) => call(route.PUT, { token: u.token, method: "PUT", body: { study_id: study.id, ...base, ...body } });
async function get(u: TestUser, q = `?study=${study.id}`) {
  const res = await route.GET(apiRequest(`/api/v1/p360/reminders${q}`, { method: "GET", token: u.token }));
  return { status: res.status, body: await res.json() };
}
async function window(key: string, startH: number, endH: number, status = "scheduled") {
  const a = await admin().from("participant_activities").insert([{ participant_id: pid, study_id: study.id, instrument_version_id: versionId,
    activity_type: "diary", status, window_start: hours(startH), window_end: hours(endH) }]).select("id").single();
  if (a.error) throw a.error;
  win[key] = a.data.id;
}
async function queue() {
  const r = await admin().rpc("p360_queue_reminders");
  expect(r.error).toBeNull();
}
async function rows() {
  const { data } = await admin().from("participant_notifications").select("activity_id, kind, status, reason").eq("participant_id", pid);
  return data ?? [];
}
const row = async (key: string, kind: string) => (await rows()).find((r) => r.activity_id === win[key] && r.kind === kind);
/** Claims due reminders and marks ours sent; anything claimed from other DEV fixtures goes back to pending. */
async function claimAndSend() {
  const { data, error } = await admin().rpc("p360_claim_reminders", { p_limit: 500 });
  expect(error).toBeNull();
  const mine = await rows();
  const ids = new Set(mine.map((r) => r.activity_id));
  const out: { id: string; kind: string; recipient_email: string; lang: string; window_end: string; time_zone: string }[] = [];
  for (const n of data ?? []) {
    const { data: q } = await admin().from("participant_notifications").select("activity_id").eq("id", n.id).single();
    if (q && ids.has(q.activity_id)) { out.push(n); await admin().rpc("p360_mark_reminder", { p_id: n.id, p_sent: true, p_error: null }); }
    else await admin().from("participant_notifications").update({ status: "pending" }).eq("id", n.id);
  }
  return out;
}

beforeAll(async () => {
  org = await fx.org("p52-site", "Site");
  otherOrg = await fx.org("p52-other", "Site");
  study = await fx.study(org, "p52");
  coordinator = await fx.user("p52-coord", { orgId: org, role: "Site Coordinator" });
  inv = await fx.user("p52-inv", { orgId: org, role: "Investigator" });
  outsider = await fx.user("p52-out", { orgId: otherOrg, role: "Investigator" });
  patient = await fx.user("p52-patient");
  await fx.member(org, study.id, inv, "Investigator");
  const ins = await admin().from("instruments").insert([{ org_id: org, name: `Migraine diary ${fx.runId}` }]).select("id").single();
  if (ins.error) throw ins.error;
  instrumentId = ins.data.id;
  const ver = await admin().from("instrument_versions").insert([{ instrument_id: instrumentId, version_label: "1" }]).select("id").single();
  if (ver.error) throw ver.error;
  versionId = ver.data.id;
  const p = await admin().from("participants").insert([{ org_id: org, study_id: study.id, participant_code: `R-${fx.runId}`,
    email: patient.email, status: "enrolled", enrolled_at: hours(-48), language_preference: "es" }]).select("id").single();
  if (p.error) throw p.error;
  pid = p.data.id;
  const acct = await admin().from("p360_accounts").insert([{ org_id: org, participant_id: pid, auth_user_id: patient.id, status: "active", activated_at: hours(-47) }]);
  if (acct.error) throw acct.error;
  const pref = await admin().from("participant_preferences").insert([{ participant_id: pid, timezone: "UTC" }]);
  if (pref.error) throw pref.error;
  await window("ready", -0.2, 5);        // opened 12 minutes ago
  await window("closing", -3, 1);        // opened before switch-on; closes in 1 hour
  await window("done", -0.2, 5, "completed");
  await window("future", 5, 10);
});

afterAll(async () => {
  const db = admin();
  await db.from("participant_notifications").delete().eq("participant_id", pid);
  await db.from("participant_preferences").delete().eq("participant_id", pid);
  await db.from("p360_study_settings").delete().eq("study_id", study.id);
  for (const t of ["p360_audit_trail", "p360_accounts", "participant_responses", "participant_activities"]) await db.from(t).delete().eq("participant_id", pid);
  await db.from("participants").delete().eq("id", pid);
  if (versionId) await db.from("instrument_versions").delete().eq("id", versionId);
  if (instrumentId) await db.from("instruments").delete().eq("id", instrumentId);
  await db.from("p360_audit_trail").delete().eq("org_id", org);
  await fx.cleanup();
});

describe("settings", () => {
  it("nothing is queued while reminders are off", async () => {
    await queue();
    expect(await rows()).toEqual([]);
  });

  it("only an Investigator or PI changes them; switching on needs the approval reference and date", async () => {
    expect((await put(coordinator, { on: true, approval_ref: "IRB-2026-114", approval_date: today() })).status).toBe(403);
    expect((await put(inv, { on: true })).status).toBe(400);
    expect((await put(inv, { on: true, approval_ref: "IRB-2026-114", approval_date: "2999-01-01" })).status).toBe(400);
    expect((await put(inv, { on: true, approval_ref: "IRB-2026-114", approval_date: today() })).status).toBe(200);
    const g = await get(coordinator);
    expect(g.status).toBe(200);
    expect(g.body.settings).toMatchObject({ on: true, approval_ref: "IRB-2026-114", quiet_start: "00:00", can_edit: false });
    // Treat reminders as switched on an hour ago, so the window that opened 12 minutes ago counts.
    await admin().from("p360_study_settings").update({ reminders_on_at: hours(-1) }).eq("study_id", study.id);
  });
});

describe("queue and send", () => {
  it("queues 'ready' for a window that opened after switch-on and 'closing' before close; nothing for done or future", async () => {
    await queue();
    await queue(); // a second run adds nothing
    const r = await rows();
    expect(r.filter((x) => x.activity_id === win.ready)).toEqual([{ activity_id: win.ready, kind: "ready", status: "pending", reason: null }]);
    expect(r.filter((x) => x.activity_id === win.closing)).toEqual([{ activity_id: win.closing, kind: "closing", status: "pending", reason: null }]);
    expect(r.some((x) => x.activity_id === win.done || x.activity_id === win.future)).toBe(false);
  });

  it("claims them for the participant's login email and language", async () => {
    const sent = await claimAndSend();
    expect(sent.map((s) => s.kind).sort()).toEqual(["closing", "ready"]);
    expect(sent.every((s) => s.recipient_email === patient.email && s.lang === "es" && s.time_zone === "UTC")).toBe(true);
    expect((await row("ready", "ready"))?.status).toBe("sent");
  });

  it("the email names no study, questionnaire or condition", () => {
    const m = reminderEmail({ kind: "closing", lang: "en", window_end: hours(1), time_zone: "UTC" });
    expect(m.subject).toBe("You have a study entry to complete");
    expect(m.html).toContain("It closes at");
    expect(m.html).not.toContain("Migraine");
    expect(m.html).not.toContain(study.code);
    expect(reminderEmail({ kind: "ready", lang: "es", window_end: hours(1), time_zone: "UTC" }).subject).toBe("Tiene una entrada del estudio por completar");
  });

  it("an entry done after queueing is skipped at send time", async () => {
    await window("answered", -0.1, 4);
    await queue();
    expect((await row("answered", "ready"))?.status).toBe("pending");
    const r = await admin().from("participant_responses").insert([{ participant_id: pid, activity_id: win.answered, instrument_version_id: versionId,
      payload: {}, entered_at_device: hours(0), received_at_server: hours(0) }]);
    expect(r.error).toBeNull();
    await claimAndSend();
    expect(await row("answered", "ready")).toMatchObject({ status: "skipped", reason: "entry done or closed" });
  });
});

describe("participant choice and limits", () => {
  it("the participant can switch reminders off; new ones are recorded as skipped", async () => {
    expect((await call(route.PATCH, { token: patient.token, method: "PATCH", body: { off: true } })).status).toBe(200);
    const mine = await get(patient, "");
    expect(mine.body).toMatchObject({ reminders_off: true, study_on: true });
    expect(mine.body.messages.length).toBe(2);
    await window("optout", -0.1, 4);
    await queue();
    expect(await row("optout", "ready")).toMatchObject({ status: "skipped", reason: "switched off by the participant" });
    expect((await call(route.PATCH, { token: patient.token, method: "PATCH", body: { off: false } })).status).toBe(200);
  });

  it("the daily limit is respected", async () => {
    expect((await put(inv, { on: true, approval_ref: "IRB-2026-114", approval_date: today(), daily_limit: 2 })).status).toBe(200);
    await window("limit", -0.1, 4);
    await queue();
    await claimAndSend();
    expect(await row("limit", "ready")).toMatchObject({ status: "skipped", reason: "daily limit" });
  });

  it("a participant who stopped taking part gets none", async () => {
    await admin().from("participants").update({ status: "withdrawn" }).eq("id", pid);
    await window("withdrawn", -0.1, 4);
    await queue();
    expect(await row("withdrawn", "ready")).toMatchObject({ status: "skipped", reason: "participant not taking part" });
    await admin().from("participants").update({ status: "enrolled" }).eq("id", pid);
  });

  it("quiet hours move a reminder to the morning, in the participant's time zone", async () => {
    const at = "2026-11-26T22:30:00Z";
    const moved = await admin().rpc("p360_outside_quiet", { p_at: at, p_tz: "America/Chicago", p_start: "21:00", p_end: "08:00" });
    expect(moved.error).toBeNull();
    expect(new Date(moved.data).toISOString()).toBe("2026-11-26T22:30:00.000Z"); // 16:30 in Chicago: not quiet
    const night = await admin().rpc("p360_outside_quiet", { p_at: "2026-11-27T04:00:00Z", p_tz: "America/Chicago", p_start: "21:00", p_end: "08:00" });
    expect(new Date(night.data).toISOString()).toBe("2026-11-27T14:00:00.000Z"); // 22:00 Chicago -> 08:00 next morning
  });
});

describe("site view", () => {
  it("staff see the last reminder and repeated failures", async () => {
    let g = await get(coordinator);
    let me = g.body.status.find((s: { participant_id: string }) => s.participant_id === pid);
    expect(me.last_sent_at).not.toBeNull();
    expect(me.failing).toBe(false);
    for (const k of ["fail1", "fail2"]) {
      await window(k, -10, -9, "missing");
      await admin().from("participant_notifications").insert([{ org_id: org, study_id: study.id, participant_id: pid, activity_id: win[k], kind: "ready",
        scheduled_for: hours(-9.5 + (k === "fail2" ? 9.6 : 9.55)), status: "failed", attempts: 5, reason: "Email could not be sent" }]);
    }
    g = await get(coordinator);
    me = g.body.status.find((s: { participant_id: string }) => s.participant_id === pid);
    expect(me.failing).toBe(true);
  });

  it("another organisation sees nothing, the participant can't write the outbox, and the audit chain is intact", async () => {
    expect((await get(outsider)).status).toBe(404);
    const ins = await patient.db.from("participant_notifications").insert([{ participant_id: pid, kind: "ready" }]);
    expect(ins.error).not.toBeNull();
    const { data: audit } = await admin().from("p360_audit_trail").select("action").eq("org_id", org);
    const actions = (audit ?? []).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(["Reminders switched on", "Reminders switched off by participant", "Reminders switched on by participant", "Reminder settings changed"]));
    const { data, error } = await admin().rpc("verify_p360_audit_chain", { p_org_id: org });
    expect(error).toBeNull();
    expect((data ?? []).every((x: { is_valid: boolean }) => x.is_valid)).toBe(true);
  });
});
