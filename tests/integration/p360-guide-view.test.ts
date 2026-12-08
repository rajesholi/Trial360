// Part 57: Participant360 first sign-in guide and participant settings per questionnaire version (DEV only).
// Settings saved on drafts only, frozen on publish, copied to a new version, audited; "My answers" follows the view
// period; the guide is recorded once.
// Requirements (Participant360 URS, docs/participant360/validation/requirements.csv): PTP-42, PTP-48
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, apiRequest, call, type TestUser } from "./fixtures";
import * as settings from "@/app/api/v1/p360/library/versions/[versionId]/settings/route";
import * as newVersion from "@/app/api/v1/p360/library/[id]/versions/route";
import * as guide from "@/app/api/v1/p360/guide/route";
import * as me from "@/app/api/v1/p360/me/route";
import * as corrections from "@/app/api/v1/p360/corrections/route";

const fx = new Fixtures();
let org: string;
let study: { id: string; code: string };
let coordinator: TestUser;
let auditor: TestUser;
let patient: TestUser;
let instrumentId: string;
let v1: string;
let v2: string;
let pid: string;

const days = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();
const S = { view_period_days: 7, allow_read_aloud: true, fixed_text_size: false, show_trend: false };
const save = (u: TestUser, versionId: string, body: unknown) => call(settings.PUT, { token: u.token, method: "PUT", body, params: { versionId } });
async function myEntries() {
  const res = await corrections.GET(apiRequest("/api/v1/p360/corrections", { method: "GET", token: patient.token }));
  return (await res.json()).entries as { response_id: string; show_trend: boolean }[];
}
async function answer(daysAgo: number) {
  const a = await admin().from("participant_activities").insert([{ participant_id: pid, study_id: study.id, instrument_version_id: v1,
    activity_type: "diary", status: "completed", window_start: days(-daysAgo - 0.1), window_end: days(-daysAgo + 0.1) }]).select("id").single();
  if (a.error) throw a.error;
  const r = await admin().from("participant_responses").insert([{ participant_id: pid, activity_id: a.data.id, instrument_version_id: v1,
    payload: { pain: 4 }, entered_at_device: days(-daysAgo), received_at_server: days(-daysAgo) }]).select("id").single();
  if (r.error) throw r.error;
  await admin().from("participant_responses").update({ received_at_server: days(-daysAgo) }).eq("id", r.data.id);
  return r.data.id as string;
}

beforeAll(async () => {
  org = await fx.org("p57-site", "Site");
  study = await fx.study(org, "p57");
  coordinator = await fx.user("p57-coord", { orgId: org, role: "Site Coordinator" });
  auditor = await fx.user("p57-aud", { orgId: org, role: "Auditor" });
  patient = await fx.user("p57-patient");
  const ins = await admin().from("instruments").insert([{ org_id: org, name: `View diary ${fx.runId}`, copyright_owner: "Test" }]).select("id").single();
  if (ins.error) throw ins.error;
  instrumentId = ins.data.id;
  const ver = await admin().from("instrument_versions").insert([{ instrument_id: instrumentId, version_label: "1" }]).select("id").single();
  if (ver.error) throw ver.error;
  v1 = ver.data.id;
  const ap = await admin().rpc("p360_apply_questionnaire", { p_version: v1, p_q: { resourceType: "Questionnaire", item: [
    { linkId: "pain", type: "integer", required: true, text: "Pain today" }] } });
  if (ap.error) throw ap.error;
  const p = await admin().from("participants").insert([{ org_id: org, study_id: study.id, participant_code: `G-${fx.runId}`,
    email: patient.email, status: "enrolled", enrolled_at: days(-30) }]).select("id").single();
  if (p.error) throw p.error;
  pid = p.data.id;
  const acct = await admin().from("p360_accounts").insert([{ org_id: org, participant_id: pid, auth_user_id: patient.id, status: "active", activated_at: days(-29) }]);
  if (acct.error) throw acct.error;
});

afterAll(async () => {
  const db = admin();
  for (const t of ["p360_audit_trail", "p360_accounts", "participant_responses", "participant_activities"]) await db.from(t).delete().eq("participant_id", pid);
  await db.from("participants").delete().eq("id", pid);
  for (const v of [v2, v1].filter(Boolean)) { await db.from("instrument_items").delete().eq("instrument_version_id", v); await db.from("instrument_versions").delete().eq("id", v); }
  await db.from("instruments").delete().eq("id", instrumentId);
  await db.from("p360_audit_trail").delete().eq("org_id", org);
  await fx.cleanup();
});

describe("participant settings per questionnaire version", () => {
  it("defaults: past answers 7 days, read aloud on, text size follows participant, no trend", async () => {
    const { data } = await admin().from("instrument_versions").select("view_period_days, allow_read_aloud, fixed_text_size, show_trend").eq("id", v1).single();
    expect(data).toEqual({ view_period_days: 7, allow_read_aloud: true, fixed_text_size: false, show_trend: false });
  });

  it("an Auditor can't change them; out-of-range values are refused", async () => {
    expect((await save(auditor, v1, S)).status).toBe(403);
    expect((await save(coordinator, v1, { ...S, view_period_days: 91 })).status).toBe(400);
  });

  it("a Site Coordinator saves them on a draft, and the change is audited", async () => {
    const r = await save(coordinator, v1, { view_period_days: 14, allow_read_aloud: false, fixed_text_size: true, show_trend: true });
    expect(r.status).toBe(200);
    const { data } = await admin().from("p360_audit_trail").select("detail").eq("org_id", org).eq("action", "Questionnaire participant settings saved");
    expect(data?.[0]?.detail).toMatchObject({ to: { view_period_days: 14, allow_read_aloud: false, fixed_text_size: true, show_trend: true } });
  });

  it("they are frozen once the version is published, and copied to the next version", async () => {
    const pub = await admin().from("instrument_versions").update({ status: "published", published_at: new Date().toISOString() }).eq("id", v1);
    expect(pub.error).toBeNull();
    expect((await save(coordinator, v1, S)).status).toBe(409);
    const nv = await call(newVersion.POST, { token: coordinator.token, method: "POST", body: {}, params: { id: instrumentId } });
    expect(nv.status).toBe(201);
    v2 = nv.body.version_id;
    const { data } = await admin().from("instrument_versions").select("view_period_days, allow_read_aloud, fixed_text_size, show_trend").eq("id", v2).single();
    expect(data).toEqual({ view_period_days: 14, allow_read_aloud: false, fixed_text_size: true, show_trend: true });
  });
});

describe("My answers follows the view period", () => {
  it("shows answers inside the period (14 days) and not older ones", async () => {
    const recent = await answer(3);
    const older = await answer(20);
    const ids = (await myEntries()).map((e) => e.response_id);
    expect(ids).toContain(recent);
    expect(ids).not.toContain(older);
    expect((await myEntries())[0].show_trend).toBe(true);
  });

  it("a view period of 0 hides past answers", async () => {
    const ver = await admin().from("instrument_versions").insert([{ instrument_id: instrumentId, version_label: "zero", status: "retired", view_period_days: 0 }]).select("id").single();
    expect(ver.error).toBeNull();
    const a = await admin().from("participant_activities").insert([{ participant_id: pid, study_id: study.id, instrument_version_id: ver.data!.id,
      activity_type: "diary", status: "completed", window_start: days(-1.1), window_end: days(-0.9) }]).select("id").single();
    const r = await admin().from("participant_responses").insert([{ participant_id: pid, activity_id: a.data!.id, instrument_version_id: ver.data!.id,
      payload: {}, entered_at_device: days(-1), received_at_server: days(-1) }]).select("id").single();
    expect((await myEntries()).map((e) => e.response_id)).not.toContain(r.data!.id);
    await admin().from("participant_responses").delete().eq("id", r.data!.id);
    await admin().from("participant_activities").delete().eq("id", a.data!.id);
    await admin().from("instrument_versions").delete().eq("id", ver.data!.id);
  });
});

describe("first sign-in guide", () => {
  it("is not done at first, then recorded once with an audit entry", async () => {
    const before = await call(me.GET, { token: patient.token, method: "GET" });
    expect(before.body.guide_done).toBe(false);
    expect((await call(guide.POST, { token: patient.token, method: "POST", body: { skipped: false } })).status).toBe(200);
    expect((await call(guide.POST, { token: patient.token, method: "POST", body: { skipped: true } })).status).toBe(200);
    const after = await call(me.GET, { token: patient.token, method: "GET" });
    expect(after.body.guide_done).toBe(true);
    const { data } = await admin().from("p360_audit_trail").select("action").eq("participant_id", pid).in("action", ["guide_done", "guide_skipped"]);
    expect(data).toEqual([{ action: "guide_done" }]);
  });

  it("staff can't mark a guide done (no participant account)", async () => {
    expect((await call(guide.POST, { token: coordinator.token, method: "POST", body: {} })).status).toBeGreaterThanOrEqual(400);
  });
});
