// Part 45: Participant360 invites, activation, own-record lookup and server-checked diary answers (DEV only).
// Requirements (Participant360 URS, docs/participant360/validation/requirements.csv): PTP-01, PTP-02, PTP-03, PTP-09, PTP-15, PTP-16, PTP-17, PTP-41
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, anonClient, call, type TestUser } from "./fixtures";
import { POST as invite } from "@/app/api/v1/p360/invites/route";
import { POST as lookup } from "@/app/api/v1/p360/invites/lookup/route";
import { POST as accept } from "@/app/api/v1/p360/invites/accept/route";
import { GET as me } from "@/app/api/v1/p360/me/route";
import { POST as respond } from "@/app/api/v1/p360/responses/route";

const fx = new Fixtures();
let org: string;
let otherOrg: string;
let study: { id: string; code: string };
let coordinator: TestUser;
let outsider: TestUser;
let enrolledId: string;
let screeningId: string;
let enrolledEmail: string;
let patientToken = "";
let patientDb: ReturnType<typeof anonClient>;
const createdLogins: string[] = [];
const acts: Record<string, string> = {};
let versionId: string;
let instrumentId: string;
let requiredItem: string;

const post: typeof call = (h, o) => call(h, { ...o, method: "POST" });
const hours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();

beforeAll(async () => {
  org = await fx.org("p360-site", "Site");
  otherOrg = await fx.org("p360-other", "Site");
  study = await fx.study(org, "p360");
  coordinator = await fx.user("p360-coord", { orgId: org, role: "Site Coordinator" });
  outsider = await fx.user("p360-out", { orgId: otherOrg, role: "Site Coordinator" });
  enrolledEmail = `p360-${fx.runId}@example.test`;

  const { data: parts, error } = await admin().from("participants").insert([
    { org_id: org, study_id: study.id, participant_code: `P-${fx.runId}-E`, full_name: "Dana Tester", email: enrolledEmail,
      status: "Enrolled", enrolled_at: hours(-48) },
    { org_id: org, study_id: study.id, participant_code: `P-${fx.runId}-S`, email: `p360s-${fx.runId}@example.test`, status: "screening" },
  ]).select("id, participant_code");
  if (error) throw error;
  enrolledId = parts.find((p) => p.participant_code.endsWith("-E"))!.id;
  screeningId = parts.find((p) => p.participant_code.endsWith("-S"))!.id;

  const ins = await admin().from("instruments").insert([{ org_id: org, name: `Diary ${fx.runId}` }]).select("id").single();
  if (ins.error) throw ins.error;
  instrumentId = ins.data.id;
  // Part 46: questions come from a FHIR Questionnaire; answers are keyed by question id (linkId).
  const ver = await admin().from("instrument_versions").insert([{ instrument_id: instrumentId, version_label: "1" }]).select("id").single();
  if (ver.error) throw ver.error;
  versionId = ver.data.id;
  const applied = await admin().rpc("p360_apply_questionnaire", { p_version: versionId, p_q: {
    resourceType: "Questionnaire", status: "draft", item: [
      { linkId: "pain", type: "integer", required: true, text: "Pain today", extension: [
        { url: "http://hl7.org/fhir/StructureDefinition/minValue", valueInteger: 0 },
        { url: "http://hl7.org/fhir/StructureDefinition/maxValue", valueInteger: 10 }] },
      { linkId: "notes", type: "text", required: false, text: "Notes" },
    ] } });
  if (applied.error) throw applied.error;
  const pub = await admin().from("instrument_versions").update({ status: "published", published_at: new Date().toISOString() }).eq("id", versionId);
  if (pub.error) throw pub.error;
  requiredItem = "pain";

  const a = await admin().from("participant_activities").insert([
    { participant_id: enrolledId, study_id: study.id, instrument_version_id: versionId, status: "due", window_start: hours(-2), window_end: hours(22) },
    { participant_id: enrolledId, study_id: study.id, instrument_version_id: versionId, status: "scheduled", window_start: hours(20), window_end: hours(44) },
    { participant_id: enrolledId, study_id: study.id, instrument_version_id: versionId, status: "due", window_start: hours(-30), window_end: hours(-6) },
    { participant_id: enrolledId, study_id: study.id, instrument_version_id: versionId, status: "due", window_start: hours(-30), window_end: hours(-6) },
  ]).select("id, window_start");
  if (a.error) throw a.error;
  [acts.open, acts.future, acts.closed, acts.closedOffline] = a.data.map((r) => r.id);
});

afterAll(async () => {
  const db = admin();
  const ids = [enrolledId, screeningId].filter(Boolean);
  if (ids.length) {
    await db.from("p360_audit_trail").delete().in("participant_id", ids);
    await db.from("p360_invites").delete().in("participant_id", ids);
    await db.from("p360_accounts").delete().in("participant_id", ids);
    await db.from("participant_responses").delete().in("participant_id", ids);
    await db.from("participant_activities").delete().in("participant_id", ids);
    await db.from("participants").delete().in("id", ids);
  }
  if (versionId) await db.from("instrument_items").delete().eq("instrument_version_id", versionId);
  if (versionId) await db.from("instrument_versions").delete().eq("id", versionId);
  if (instrumentId) await db.from("instruments").delete().eq("id", instrumentId);
  for (const id of createdLogins) await db.auth.admin.deleteUser(id);
  await fx.cleanup();
});

describe("Participant360 invites", () => {
  it("refuses a participant who is not Enrolled or Active", async () => {
    const r = await post(invite, { token: coordinator.token, body: { participant_id: screeningId } });
    expect(r.status).toBe(409);
  });

  it("hides participants of another organisation", async () => {
    const r = await post(invite, { token: outsider.token, body: { participant_id: enrolledId } });
    expect(r.status).toBe(404);
  });

  let link = "";
  it("invites an Enrolled participant, stores only a hash, and audits it", async () => {
    const r = await post(invite, { token: coordinator.token, body: { participant_id: enrolledId, language: "es" } });
    expect(r.status).toBe(200);
    expect(r.body.sent_to).toBe(`p•••@example.test`);
    // Email is off in tests, so the link comes back for hand-over.
    link = r.body.link ?? "";
    expect(link).toContain("/participant360/activate?token=");

    const token = decodeURIComponent(link.split("token=")[1]);
    const { data: inv } = await admin().from("p360_invites").select("token_hash, language").eq("participant_id", enrolledId);
    expect(inv!.length).toBe(1);
    expect(inv![0].token_hash).not.toContain(token);
    expect(inv![0].language).toBe("es");

    const { data: acct } = await admin().from("p360_accounts").select("status").eq("participant_id", enrolledId).single();
    expect(acct!.status).toBe("invited");
    const { data: audit } = await coordinator.db.from("p360_audit_trail").select("action, actor_type, actor_id").eq("participant_id", enrolledId);
    expect(audit).toEqual([{ action: "Invite sent", actor_type: "staff", actor_id: coordinator.id }]);
  });

  it("a second invite replaces the first link", async () => {
    const first = decodeURIComponent(link.split("token=")[1]);
    const r = await post(invite, { token: coordinator.token, body: { participant_id: enrolledId } });
    expect(r.status).toBe(200);
    const old = await post(lookup, { body: { token: first } });
    expect(old.body.state).toBe("revoked");
    link = r.body.link;
  });

  it("shows a masked email for a valid link and nothing for an unknown one", async () => {
    const token = decodeURIComponent(link.split("token=")[1]);
    const ok = await post(lookup, { body: { token } });
    expect(ok.body).toMatchObject({ state: "valid", first_name: "Dana", email: "p•••@example.test", language: "en" });
    const bad = await post(lookup, { body: { token: "x".repeat(43) } });
    expect(bad.body).toMatchObject({ state: "unknown", email: "" });
  });

  it("rejects a weak password, then activates the account once", async () => {
    const token = decodeURIComponent(link.split("token=")[1]);
    const weak = await post(accept, { body: { token, password: "short" } });
    expect(weak.status).toBe(400);

    const password = `Diary-${fx.runId}-2026`;
    const ok = await post(accept, { body: { token, password } });
    expect(ok.status).toBe(200);
    const again = await post(accept, { body: { token, password } });
    expect(again.status).toBe(410);

    const { data: acct } = await admin().from("p360_accounts").select("status, auth_user_id, activated_at").eq("participant_id", enrolledId).single();
    expect(acct!.status).toBe("active");
    createdLogins.push(acct!.auth_user_id);

    patientDb = anonClient();
    const { data: s, error } = await patientDb.auth.signInWithPassword({ email: enrolledEmail, password });
    expect(error).toBeNull();
    patientToken = s.session!.access_token;
  });

  it("refuses a new invite once the account is active", async () => {
    const r = await post(invite, { token: coordinator.token, body: { participant_id: enrolledId } });
    expect(r.status).toBe(409);
  });
});

describe("Participant360 own record and diary answers", () => {
  it("/me returns the participant linked to the login", async () => {
    const r = await call(me, { token: patientToken });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ id: enrolledId, participant_code: `P-${fx.runId}-E`, study: { study_id: study.code } });
  });

  it("/me is 404 for a staff login", async () => {
    const r = await call(me, { token: coordinator.token });
    expect(r.status).toBe(404);
  });

  it("reads the questions of its own diary, and no other questionnaire", async () => {
    const own = await patientDb.from("instrument_items").select("id").eq("instrument_version_id", versionId);
    expect(own.error).toBeNull();
    expect(own.data!.length).toBe(2);
    const other = await admin().from("instrument_versions").insert([{ instrument_id: instrumentId, version_label: "2.0" }]).select("id").single();
    await admin().from("instrument_items").insert([{ instrument_version_id: other.data!.id, item_order: 1, item_type: "text", label_en: "Hidden", required: false }]);
    const hidden = await patientDb.from("instrument_items").select("id").eq("instrument_version_id", other.data!.id);
    expect(hidden.data ?? []).toEqual([]);
    await admin().from("instrument_items").delete().eq("instrument_version_id", other.data!.id);
    await admin().from("instrument_versions").delete().eq("id", other.data!.id);
  });

  it("the browser can no longer insert answers directly", async () => {
    const r = await patientDb.from("participant_responses").insert([{ participant_id: enrolledId, activity_id: acts.open, payload: {}, entered_at_device: hours(0) }]);
    expect(r.error).not.toBeNull();
  });

  it("refuses missing required answers and out-of-range numbers", async () => {
    const base = { activity_id: acts.open, entered_at_device: hours(0) };
    const missing = await post(respond, { token: patientToken, body: { ...base, payload: {} } });
    expect(missing.status).toBe(400);
    expect(missing.body.error.details).toEqual({ question: "Pain today" });
    const range = await post(respond, { token: patientToken, body: { ...base, payload: { [requiredItem]: 11 } } });
    expect(range.status).toBe(400);
  });

  it("saves an answer in the window with server time, once", async () => {
    const body = { activity_id: acts.open, entered_at_device: hours(0), payload: { [requiredItem]: 4 }, device_timezone: "America/Chicago" };
    const r = await post(respond, { token: patientToken, body });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ window: "in_window", clock: "consistent" });
    const again = await post(respond, { token: patientToken, body });
    expect(again.status).toBe(409);

    const { data: act } = await admin().from("participant_activities").select("status, completed_at").eq("id", acts.open).single();
    expect(act!.status).toBe("completed");
    const { data: resp } = await admin().from("participant_responses").select("received_at_server, window_evaluation_result").eq("id", r.body.id).single();
    expect(Math.abs(Date.parse(resp!.received_at_server) - Date.now())).toBeLessThan(120_000);
  });

  it("refuses a window that is not open yet or already closed", async () => {
    const early = await post(respond, { token: patientToken, body: { activity_id: acts.future, entered_at_device: hours(0), payload: { [requiredItem]: 1 } } });
    expect(early.status).toBe(409);
    const late = await post(respond, { token: patientToken, body: { activity_id: acts.closed, entered_at_device: hours(0), payload: { [requiredItem]: 1 } } });
    expect(late.status).toBe(409);
  });

  it("accepts an offline entry made inside a window that has since closed, and flags it", async () => {
    const r = await post(respond, { token: patientToken, body: {
      activity_id: acts.closedOffline, entered_at_device: hours(-10), submitted_offline: true, payload: { [requiredItem]: 2 } } });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ window: "in_window_offline", clock: "offline_consistent" });
  });

  it("a staff login cannot submit answers for a participant", async () => {
    const r = await post(respond, { token: coordinator.token, body: { activity_id: acts.future, entered_at_device: hours(0), payload: {} } });
    expect(r.status).toBe(404);
  });

  it("keeps an intact, append-only audit chain", async () => {
    const { data: audit } = await admin().from("p360_audit_trail").select("id, action").eq("participant_id", enrolledId).order("sequence_no");
    // Part 47: /me marks the two windows that had already closed as missed; the late offline answer then completes one.
    expect(audit!.map((a) => a.action)).toEqual(["Invite sent", "Invite sent", "Account activated", "Diary window missed",
      "Diary window missed", "Diary answer received", "Diary answer received"]);
    const { data: chain } = await coordinator.db.rpc("verify_p360_audit_chain", { p_org_id: org });
    expect((chain as { is_valid: boolean }[]).every((r) => r.is_valid)).toBe(true);

    const upd = await coordinator.db.from("p360_audit_trail").update({ action: "changed" }).eq("id", audit![0].id).select("id");
    expect(upd.data ?? []).toEqual([]);
    const { data: still } = await admin().from("p360_audit_trail").select("action").eq("id", audit![0].id).single();
    expect(still!.action).toBe("Invite sent");
  });
});
