// Part 47: Participant360 study schedules and diary windows (DEV only). Roles, lock, windows at enrolment through
// the participants trigger, no duplicates, missed windows, offline completion within 72 hours, withdrawal, ending a
// schedule, time zone re-timing, and the shared window-time cases run against the database.
// Requirements (Participant360 URS, docs/participant360/validation/requirements.csv): PTP-04, PTP-10, PTP-11, PTP-12, PTP-13, PTP-16, PTP-17, PTP-41
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, anonClient, call, type TestUser } from "./fixtures";
import { GET as list, POST as create } from "@/app/api/v1/p360/schedules/route";
import { PUT as update } from "@/app/api/v1/p360/schedules/[id]/route";
import { POST as act } from "@/app/api/v1/p360/schedules/[id]/[action]/route";
import { POST as respond } from "@/app/api/v1/p360/responses/route";

const cases = JSON.parse(readFileSync("tests/fixtures/p360-schedule-cases.json", "utf8")).cases;
const fx = new Fixtures();
let org: string;
let otherOrg: string;
let study: { id: string; code: string };
let coordinator: TestUser;
let investigator: TestUser;
let outsider: TestUser;
let instrumentId: string;
let versionId: string;
let scheduleId: string;
const pids: Record<string, string> = {};
const logins: string[] = [];

const post: typeof call = (h, o) => call(h, { ...o, method: "POST" });
const hours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
// Window 1 = today 00:00 to 24:00 UTC, so it is open now; 5 daily windows.
const body = () => ({ study_id: study.id, instrument_version_id: versionId, label: "Daily diary", frequency: "daily", repeat_every_days: null,
  occurrences: 5, start_day: 0, open_time: "00:00", window_hours: 24, default_timezone: "UTC" });

async function windowsOf(pid: string) {
  const { data } = await admin().from("participant_activities").select("id, occurrence, status, window_start, window_end, schedule_id")
    .eq("participant_id", pid).order("occurrence");
  return data ?? [];
}
async function enrol(code: string, status = "Enrolled") {
  const { data, error } = await admin().from("participants").insert([{ org_id: org, study_id: study.id, participant_code: `${code}-${fx.runId}`,
    email: `p47-${code.toLowerCase()}-${fx.runId}@example.test`, status, enrolled_at: hours(-1) }]).select("id").single();
  if (error) throw error;
  pids[code] = data.id;
  return data.id;
}

beforeAll(async () => {
  org = await fx.org("p47-site", "Site");
  otherOrg = await fx.org("p47-other", "Site");
  study = await fx.study(org, "p47");
  coordinator = await fx.user("p47-coord", { orgId: org, role: "Site Coordinator" });
  investigator = await fx.user("p47-inv", { orgId: org, role: "Investigator" });
  outsider = await fx.user("p47-out", { orgId: otherOrg, role: "Site Coordinator" });
  const ins = await admin().from("instruments").insert([{ org_id: org, name: `Diary ${fx.runId}`, estimated_minutes: 2 }]).select("id").single();
  if (ins.error) throw ins.error;
  instrumentId = ins.data.id;
  const ver = await admin().from("instrument_versions").insert([{ instrument_id: instrumentId, version_label: "1" }]).select("id").single();
  if (ver.error) throw ver.error;
  versionId = ver.data.id;
  const ap = await admin().rpc("p360_apply_questionnaire", { p_version: versionId, p_q: { resourceType: "Questionnaire",
    item: [{ linkId: "ok", type: "boolean", required: true, text: "Did you take your medicine?" }] } });
  if (ap.error) throw ap.error;
  await admin().from("instrument_versions").update({ status: "published", published_at: new Date().toISOString() }).eq("id", versionId);
});

afterAll(async () => {
  const db = admin();
  const ids = Object.values(pids);
  if (ids.length) {
    await db.from("p360_audit_trail").delete().in("participant_id", ids);
    await db.from("p360_accounts").delete().in("participant_id", ids);
    await db.from("participant_preferences").delete().in("participant_id", ids);
    await db.from("participant_responses").delete().in("participant_id", ids);
    await db.from("participant_activities").delete().in("participant_id", ids);
    await db.from("participants").delete().in("id", ids);
  }
  await db.from("study_instrument_config").delete().eq("org_id", org);
  if (versionId) { await db.from("instrument_items").delete().eq("instrument_version_id", versionId); await db.from("instrument_versions").delete().eq("id", versionId); }
  if (instrumentId) await db.from("instruments").delete().eq("id", instrumentId);
  await db.from("p360_audit_trail").delete().eq("org_id", org);
  for (const id of logins) await db.auth.admin.deleteUser(id);
  await fx.cleanup();
});

describe("schedules: draft, roles and lock", () => {
  it("refuses an invalid schedule with a plain reason", async () => {
    const r = await post(create, { token: coordinator.token, body: { ...body(), window_hours: 30 } });
    expect(r.status).toBe(400);
    expect(r.body.error.message).toMatch(/can't stay open past the start of the next one/);
  });

  it("a Site Coordinator drafts a schedule; nobody gets windows yet", async () => {
    await enrol("A");
    const r = await post(create, { token: coordinator.token, body: body() });
    expect(r.status).toBe(201);
    scheduleId = r.body.id;
    expect(await windowsOf(pids.A)).toHaveLength(0);
    const l = await call(list, { token: coordinator.token });
    expect(l.body.schedules.map((s: { id: string }) => s.id)).toContain(scheduleId);
    expect(l.body.enrolled[study.id]).toBe(1);
  });

  it("another organisation can't see it", async () => {
    const l = await call(list, { token: outsider.token });
    expect(l.body.schedules.map((s: { id: string }) => s.id)).not.toContain(scheduleId);
    const direct = await outsider.db.from("study_instrument_config").select("id").eq("id", scheduleId);
    expect(direct.data ?? []).toEqual([]);
  });

  it("a Site Coordinator can't activate", async () => {
    const r = await post(act, { token: coordinator.token, params: { id: scheduleId, action: "activate" }, body: { reason: "go" } });
    expect(r.status).toBe(403);
  });

  it("an Investigator activates; enrolled participants get their windows at once", async () => {
    const r = await post(act, { token: investigator.token, params: { id: scheduleId, action: "activate" }, body: { reason: "Protocol section 8.2" } });
    expect(r.status).toBe(200);
    expect(r.body.windows).toBe(5);
    const w = await windowsOf(pids.A);
    expect(w.map((x) => x.occurrence)).toEqual([1, 2, 3, 4, 5]);
    expect(w.every((x) => x.status === "scheduled" && x.schedule_id === scheduleId)).toBe(true);
    expect(Date.parse(w[0].window_start)).toBeLessThanOrEqual(Date.now());
    expect(Date.parse(w[0].window_end)).toBeGreaterThan(Date.now());
  });

  it("an active schedule can't be changed", async () => {
    const r = await call(update, { token: coordinator.token, method: "PUT", params: { id: scheduleId }, body: { ...body(), occurrences: 10 } });
    expect(r.status).toBe(409);
    const direct = await admin().from("study_instrument_config").update({ occurrences: 10 }).eq("id", scheduleId);
    expect(direct.error?.message).toBe("schedule_locked");
  });
});

describe("windows follow the participant's status (trigger on participants)", () => {
  it("enrolling in Site360 creates the windows; saving again makes no duplicates", async () => {
    const b = await enrol("B");
    expect(await windowsOf(b)).toHaveLength(5);
    await admin().from("participants").update({ status: "Enrolled", enrolled_at: hours(-1) }).eq("id", b);
    expect(await windowsOf(b)).toHaveLength(5);
  });

  it("screening gets nothing; becoming Enrolled creates the windows", async () => {
    const c = await enrol("C", "screening");
    expect(await windowsOf(c)).toHaveLength(0);
    await admin().from("participants").update({ status: "Enrolled" }).eq("id", c);
    expect(await windowsOf(c)).toHaveLength(5);
  });

  it("withdrawal cancels the unanswered windows that haven't closed, with the reason", async () => {
    await admin().from("participants").update({ status: "Withdrawn", withdrawal_reason: "test" }).eq("id", pids.B);
    const w = await windowsOf(pids.B);
    expect(w.every((x) => x.status === "cancelled")).toBe(true);
    const { data } = await admin().from("participant_activities").select("cancel_reason").eq("participant_id", pids.B).limit(1).single();
    expect(data!.cancel_reason).toBe("Participant withdrawn");
  });
});

describe("missed windows and late offline answers", () => {
  let patientToken = "";

  beforeAll(async () => {
    const email = `p47-a-${fx.runId}@example.test`;
    const password = `Pw-${fx.runId}-2026a`;
    const u = await admin().auth.admin.createUser({ email, password, email_confirm: true });
    if (u.error) throw u.error;
    logins.push(u.data.user.id);
    await admin().from("p360_accounts").insert([{ org_id: org, participant_id: pids.A, auth_user_id: u.data.user.id, status: "active", activated_at: hours(0) }]);
    const s = await anonClient().auth.signInWithPassword({ email, password });
    if (s.error) throw s.error;
    patientToken = s.data.session!.access_token;
    // Move windows 1 and 2 into the past (closed an hour ago).
    const w = await windowsOf(pids.A);
    await admin().from("participant_activities").update({ window_start: hours(-25), window_end: hours(-1) }).eq("id", w[0].id);
    await admin().from("participant_activities").update({ window_start: hours(-49), window_end: hours(-26) }).eq("id", w[1].id);
  });

  it("the server marks closed, unanswered windows missed and logs it", async () => {
    const r = await admin().rpc("p360_close_windows", { p_participant: pids.A });
    expect(r.error).toBeNull();
    expect(r.data).toBe(2);
    const w = await windowsOf(pids.A);
    expect(w.slice(0, 2).map((x) => x.status)).toEqual(["missing", "missing"]);
    const { data: audit } = await admin().from("p360_audit_trail").select("action").eq("participant_id", pids.A).eq("action", "Diary window missed");
    expect(audit).toHaveLength(2);
  });

  it("staff may not close everyone's windows, nor windows of another site's participant", async () => {
    const all = await coordinator.db.rpc("p360_close_windows", {});
    expect(all.error?.message).toBe("forbidden");
    const other = await outsider.db.rpc("p360_close_windows", { p_participant: pids.A });
    expect(other.error?.message).toBe("forbidden");
  });

  it("an online answer for a missed window is refused", async () => {
    const w = await windowsOf(pids.A);
    const r = await post(respond, { token: patientToken, body: { activity_id: w[0].id, entered_at_device: hours(0), payload: { ok: true } } });
    expect(r.status).toBe(409);
  });

  it("an offline answer made inside the window and synced within 72 hours completes the missed window", async () => {
    const w = await windowsOf(pids.A);
    const r = await post(respond, { token: patientToken, body: { activity_id: w[0].id, entered_at_device: hours(-2), submitted_offline: true, payload: { ok: true } } });
    expect(r.status).toBe(201);
    expect(r.body.window).toBe("in_window_offline");
    expect((await windowsOf(pids.A))[0].status).toBe("completed");
  });

  it("the participant's own time zone moves only the windows that haven't started", async () => {
    const before = await windowsOf(pids.A);
    const r = await admin().rpc("p360_set_timezone", { p_participant: pids.A, p_tz: "Asia/Tokyo" });
    expect(r.error).toBeNull();
    const after = await windowsOf(pids.A);
    expect(after[0].window_start).toBe(before[0].window_start); // past window unchanged
    expect(new Date(after[3].window_start).getUTCHours()).toBe(15); // 00:00 in Tokyo
    expect(after.filter((x, i) => x.window_start !== before[i].window_start).length).toBe(r.data);
  });
});

describe("ending a schedule", () => {
  it("cancels windows that haven't started; the open one stays", async () => {
    const r = await post(act, { token: investigator.token, params: { id: scheduleId, action: "end" }, body: { reason: "Treatment period over" } });
    expect(r.status).toBe(200);
    const c = await windowsOf(pids.C);
    expect(c[0].status).toBe("scheduled");
    expect(c.slice(1).every((x) => x.status === "cancelled")).toBe(true);
  });

  it("the organisation's audit chain is intact", async () => {
    const { data, error } = await admin().rpc("verify_p360_audit_chain", { p_org_id: org });
    expect(error).toBeNull();
    expect(data!.every((r: { is_valid: boolean }) => r.is_valid)).toBe(true);
  });
});

describe("window times: the database agrees with lib/p360/schedule.ts", () => {
  for (const c of cases as { name: string; enrolled_at: string; tz: string; schedule: Record<string, unknown>; expect: string[] }[]) {
    it(c.name, async () => {
      const s = c.schedule as { start_day: number; repeat_every_days: number | null; open_time: string; window_hours: number };
      const anchor = new Intl.DateTimeFormat("en-CA", { timeZone: c.tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(c.enrolled_at));
      const got: string[] = [];
      for (let k = 1; k <= c.expect.length; k++) {
        const { data, error } = await admin().rpc("p360_window", { p_anchor: anchor, p_start_day: s.start_day, p_every: s.repeat_every_days,
          p_k: k, p_open: s.open_time, p_hours: s.window_hours, p_tz: c.tz });
        expect(error).toBeNull();
        got.push(new Date((data as { window_start: string }[])[0].window_start).toISOString().replace(".000Z", "Z"));
      }
      expect(got).toEqual(c.expect);
    });
  }
});
