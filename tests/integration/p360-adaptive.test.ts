// Part 60: adaptive questionnaires (DEV only), with the synthetic sample bank. Parameters are checked against the
// questions before saving (draft only, audited); the server replays the test from the answers and refuses answers
// that don't follow it; the score is stored and audited; staff read it; another organisation can't.
// Requirements (Participant360 URS, docs/participant360/validation/requirements.csv): PTP-48
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, apiRequest, call, type TestUser } from "./fixtures";
import * as adaptiveRoute from "@/app/api/v1/p360/library/versions/[versionId]/adaptive/route";
import * as responses from "@/app/api/v1/p360/responses/route";
import * as scores from "@/app/api/v1/p360/cat-scores/route";
import { bankFromVersion, toCatAnswers } from "@/lib/p360/adaptive";
import { nextItem, replay } from "@/lib/p360/cat";
import sample from "@/lib/p360/samples/adaptive-tiredness.json";
import params from "@/lib/p360/samples/adaptive-tiredness-params.json";

const fx = new Fixtures();
let org: string;
let otherOrg: string;
let study: { id: string; code: string };
let coordinator: TestUser;
let outsider: TestUser;
let patient: TestUser;
let instrumentId: string;
let versionId: string;
let pid: string;
const acts: string[] = [];

const hours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
const putAdaptive = (u: TestUser, adaptive: unknown) => call(adaptiveRoute.PUT, { token: u.token, method: "PUT", body: { adaptive }, params: { versionId } });
const submit = (activity: string, payload: Record<string, string>) => call(responses.POST, { token: patient.token, method: "POST",
  body: { activity_id: activity, payload, entered_at_device: new Date().toISOString() } });
async function openWindow() {
  const a = await admin().from("participant_activities").insert([{ participant_id: pid, study_id: study.id, instrument_version_id: versionId,
    activity_type: "questionnaire", status: "due", window_start: hours(-1), window_end: hours(5) }]).select("id").single();
  if (a.error) throw a.error;
  acts.push(a.data.id);
  return a.data.id as string;
}
/** Answers the test as the screen would: every question answered with the given option code. */
function walk(code: string) {
  const { bank, items } = bankFromVersion(sample, params);
  const answers: Record<string, string> = {};
  const asked: string[] = [];
  for (let id = nextItem(bank!, asked, {}); id; id = nextItem(bank!, asked, toCatAnswers(items, answers)!)) { asked.push(id); answers[id] = code; }
  return { answers, asked, bank: bank!, items };
}

beforeAll(async () => {
  org = await fx.org("p60-site", "Site");
  otherOrg = await fx.org("p60-other", "Site");
  study = await fx.study(org, "p60");
  coordinator = await fx.user("p60-coord", { orgId: org, role: "Site Coordinator" });
  outsider = await fx.user("p60-out", { orgId: otherOrg, role: "Site Coordinator" });
  patient = await fx.user("p60-patient");
  const ins = await admin().from("instruments").insert([{ org_id: org, name: `Adaptive ${fx.runId}`, copyright_owner: "Trial360 OS (synthetic sample)" }]).select("id").single();
  if (ins.error) throw ins.error;
  instrumentId = ins.data.id;
  const ver = await admin().from("instrument_versions").insert([{ instrument_id: instrumentId, version_label: "1" }]).select("id").single();
  if (ver.error) throw ver.error;
  versionId = ver.data.id;
  const ap = await admin().rpc("p360_apply_questionnaire", { p_version: versionId, p_q: sample });
  if (ap.error) throw ap.error;
  const p = await admin().from("participants").insert([{ org_id: org, study_id: study.id, participant_code: `A-${fx.runId}`,
    email: patient.email, status: "enrolled", enrolled_at: hours(-48) }]).select("id").single();
  if (p.error) throw p.error;
  pid = p.data.id;
  const acct = await admin().from("p360_accounts").insert([{ org_id: org, participant_id: pid, auth_user_id: patient.id, status: "active", activated_at: hours(-47) }]);
  if (acct.error) throw acct.error;
});

afterAll(async () => {
  const db = admin();
  await db.from("p360_cat_scores").delete().eq("participant_id", pid);
  await db.from("p360_alerts").delete().eq("participant_id", pid);
  for (const t of ["p360_audit_trail", "p360_accounts", "participant_responses", "participant_activities"]) await db.from(t).delete().eq("participant_id", pid);
  await db.from("participants").delete().eq("id", pid);
  await db.from("instrument_items").delete().eq("instrument_version_id", versionId);
  await db.from("instrument_versions").delete().eq("id", versionId);
  await db.from("instruments").delete().eq("id", instrumentId);
  await db.from("p360_audit_trail").delete().eq("org_id", org);
  await fx.cleanup();
});

describe("adaptive parameters in the library", () => {
  it("lists every problem and saves nothing when the parameters don't fit the questions", async () => {
    const bad = { ...params, items: { ...params.items, tired: { a: 1, b: [1, 0, 2, 3] }, nope: { a: 1, b: [0] } } };
    const r = await putAdaptive(coordinator, bad);
    expect(r.status).toBe(400);
    expect(r.body.error.details.problems.join(" | ")).toMatch(/tired: thresholds in b must go up/);
    expect(r.body.error.details.problems.join(" | ")).toMatch(/nope/);
    const { data } = await admin().from("instrument_versions").select("adaptive").eq("id", versionId).single();
    expect(data!.adaptive).toBeNull();
  });

  it("saves valid parameters on the draft, audited, and refuses changes once published", async () => {
    expect((await putAdaptive(coordinator, params)).status).toBe(200);
    const { data } = await admin().from("p360_audit_trail").select("detail").eq("org_id", org).eq("action", "Adaptive parameters saved");
    expect(data?.[0]?.detail).toMatchObject({ items: 8, min_items: 3, max_items: 6 });
    expect((await admin().from("instrument_versions").update({ status: "published", published_at: new Date().toISOString() }).eq("id", versionId)).error).toBeNull();
    expect((await putAdaptive(coordinator, null)).status).toBe(409);
  });
});

describe("adaptive answers", () => {
  it("are replayed by the server, saved and scored the same way the screen scores them", async () => {
    const { answers, asked, bank, items } = walk("3");
    expect(asked.length).toBeGreaterThanOrEqual(3);
    expect(asked.length).toBeLessThanOrEqual(6);
    const act = await openWindow();
    const r = await submit(act, answers);
    expect(r.status).toBe(201);
    const { data } = await admin().from("p360_cat_scores").select("theta, se, t_score, items_asked, engine").eq("participant_id", pid).single();
    const ref = replay(bank, toCatAnswers(items, answers)!);
    expect(ref.ok).toBe(true);
    if (ref.ok) {
      expect(data!.items_asked).toEqual(asked);
      expect(Number(data!.t_score)).toBe(ref.score.t_score);
      expect(Number(data!.se)).toBe(ref.score.se);
    }
    expect(data!.engine).toBe("grm-eap-v1");
    const audit = await admin().from("p360_audit_trail").select("detail").eq("participant_id", pid).eq("action", "adaptive_scored");
    expect(audit.data?.[0]?.detail).toMatchObject({ t_score: Number(data!.t_score) });
  });

  it("refuses answers that don't follow the test, and saves nothing", async () => {
    const { answers, asked } = walk("1");
    const unasked = sample.item.map((i) => i.linkId).find((id) => !asked.includes(id))!;
    const act = await openWindow();
    const extra = await submit(act, { ...answers, [unasked]: "1" });
    expect(extra.status).toBe(400);
    const short = await submit(act, { [asked[0]]: answers[asked[0]] });
    expect(short.status).toBe(400);
    const { count } = await admin().from("participant_responses").select("id", { count: "exact", head: true }).eq("activity_id", act);
    expect(count).toBe(0);
  });

  it("staff of the study read the score; another organisation can't", async () => {
    const mine = await scores.GET(apiRequest(`/api/v1/p360/cat-scores?participant=${pid}`, { method: "GET", token: coordinator.token }));
    expect((await mine.json()).scores).toHaveLength(1);
    const theirs = await scores.GET(apiRequest(`/api/v1/p360/cat-scores?participant=${pid}`, { method: "GET", token: outsider.token }));
    expect((await theirs.json()).scores ?? []).toHaveLength(0);
  });
});
