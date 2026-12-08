// Part 69b: participant visit dates (DEV only). A schedule-only visit plan is approved by the PI; dates are worked out
// by the server from it; staff book, record done, mark missed, add prep notes and void, with reasons where the plan
// says so; every save is audited; the browser can't write the table or send its own target dates; other
// organisations and read-only roles are refused; two saves at once don't make two records.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, apiRequest, call, type TestUser } from "./fixtures";
import * as sdRoot from "@/app/api/v1/site360/source-docs/route";
import { PUT as saveRoute } from "@/app/api/v1/site360/source-docs/versions/[versionId]/route";
import { POST as approveRoute } from "@/app/api/v1/site360/source-docs/versions/[versionId]/approve/route";
import { GET as pdfRoute } from "@/app/api/v1/site360/source-docs/versions/[versionId]/pdf/route";
import * as visits from "@/app/api/v1/site360/visits/route";
import { addDays } from "@/lib/site360/visitSchedule";
import type { Content } from "@/lib/site360/sourceDocs";

const fx = new Fixtures();
let org: string, otherOrg: string, siteId: string, otherSiteId: string;
let study: { id: string; code: string }, otherStudy: { id: string; code: string };
let coordinator: TestUser, pi: TestUser, auditor: TestUser, outsider: TestUser;
let pA: string, pB: string, versionId: string;
const today = new Date().toISOString().slice(0, 10);
const c1 = addDays(today, -10);

const plan: Content = {
  schedule: { cycle_length_days: 28, cycle_anchor: "previous_actual", max_cycles: 6, follow_up_every_days: 90, follow_up_max: 2 },
  visits: [
    { key: "d1", code: "D1", name: "Day 1", kind: "cycle", day: 1, window_before: 3, window_after: 3, assessments: [] },
    { key: "eot", code: "EOT", name: "End of treatment", kind: "eot", day: null, window_before: 0, window_after: 0, assessments: [] },
    { key: "fu", code: "FU", name: "Survival call", kind: "follow_up", day: 30, window_before: 3, window_after: 3, assessments: [] },
  ],
  assessments: [],
};
const list = (u: TestUser, extra = "") => visits.GET(apiRequest(`/api/v1/site360/visits?study=${study.id}&today=${today}${extra}`, { token: u.token })).then(async (r) => ({ status: r.status, body: await r.json() }));
const record = (u: TestUser, body: Record<string, unknown>) => call(visits.POST, { token: u.token, method: "POST", body: { participant: pA, today, ...body } });
const row = async (occ: string, p = pA) => (await admin().from("participant_visits").select("*").eq("participant_id", p).eq("occurrence_key", occ).is("voided_at", null).maybeSingle()).data;

beforeAll(async () => {
  org = await fx.org("p69b-site", "Site");
  otherOrg = await fx.org("p69b-other", "Site");
  coordinator = await fx.user("p69b-coord", { orgId: org, role: "Site Coordinator" });
  pi = await fx.user("p69b-pi", { orgId: org, role: "Investigator" });
  auditor = await fx.user("p69b-aud", { orgId: org, role: "Auditor" });
  outsider = await fx.user("p69b-out", { orgId: otherOrg, role: "Site Coordinator" });
  study = await fx.study(org, "p69b");
  otherStudy = await fx.study(otherOrg, "p69bo");
  const db = admin();
  siteId = (await db.from("sites").insert([{ org_id: org, site_name: `p69b-${fx.runId}`, site_code: "101", pi_name: "Dr Pat Lee" }]).select("id").single()).data!.id;
  otherSiteId = (await db.from("sites").insert([{ org_id: otherOrg, site_name: `p69bo-${fx.runId}` }]).select("id").single()).data!.id;
  await db.from("site_studies").insert([
    { org_id: org, site_id: siteId, study_id: study.id, status: "Active" },
    { org_id: otherOrg, site_id: otherSiteId, study_id: otherStudy.id, status: "Active" }]);
  await db.from("study_members").insert([
    { org_id: org, study_id: study.id, user_id: pi.id, email: pi.email, full_name: "PI", role: "PI", is_active: true }]);
  const { data: ps, error } = await db.from("participants").insert([
    { org_id: org, site_id: siteId, study_id: study.id, participant_code: `A-${fx.runId}`, status: "active" },
    { org_id: org, site_id: siteId, study_id: study.id, participant_code: `B-${fx.runId}`, status: "follow_up" }]).select("id, participant_code");
  if (error) throw error;
  pA = ps!.find((p) => p.participant_code.startsWith("A-"))!.id;
  pB = ps!.find((p) => p.participant_code.startsWith("B-"))!.id;
});

afterAll(async () => {
  const db = admin();
  await db.from("participant_visits").delete().eq("study_id", study.id);
  await db.from("site360_visit_windows").delete().in("participant_id", [pA, pB]);
  await db.from("participants").delete().eq("study_id", study.id);
  // Visit plans and versions can't be deleted (Part 68 D214); they stay on DEV with their site as test evidence.
  await db.from("site_studies").delete().in("site_id", [siteId, otherSiteId]);
  await fx.cleanup();
});

describe("schedule-only plan", () => {
  it("before a plan is approved there are no dates", async () => {
    const r = await list(coordinator);
    expect(r.status).toBe(200);
    expect(r.body.plan).toBeNull();
    expect(r.body.participants.every((p: { next: unknown }) => p.next === null)).toBe(true);
    expect((await record(coordinator, { occurrence: "C1.d1", action: "done", date: c1 })).status).toBe(400);
  });

  it("the PI approves visits and rules with no assessments; it makes no worksheets", async () => {
    const start = await call(sdRoot.POST, { token: coordinator.token, method: "POST", body: { study: study.id, name: "Visit schedule" } });
    versionId = start.body.id;
    const rv = async () => (await admin().from("visit_plan_versions").select("row_version").eq("id", versionId).single()).data!.row_version as number;
    const saved = await call(saveRoute, { token: coordinator.token, method: "PUT", body: { content: plan, row_version: await rv() }, params: { versionId } });
    expect(saved.status).toBe(200);
    expect(saved.body.problems).toEqual([]);
    const ok = await call(approveRoute, { token: pi.token, method: "POST", body: { row_version: await rv(), password: pi.password }, params: { versionId } });
    expect(ok.status).toBe(200);
    expect(ok.body.status).toBe("approved");
    const pdf = await pdfRoute(apiRequest(`/api/v1/site360/source-docs/versions/${versionId}/pdf`, { token: coordinator.token }), { params: Promise.resolve({ versionId }) });
    expect(pdf.status).toBe(400);
  });
});

describe("dates and records", () => {
  it("shows what to enter first; no invented dates", async () => {
    const r = await list(coordinator);
    expect(r.body.plan).toMatchObject({ version_id: versionId, schedule_only: true, ready: true });
    const a = r.body.participants.find((p: { id: string }) => p.id === pA);
    expect(a.next).toBeNull();
    expect(a.waiting).toBe("Book or record Cycle 1 · Day 1");
    const b = r.body.participants.find((p: { id: string }) => p.id === pB);
    expect(b.waiting).toBe("Enter the end of treatment date");
  });

  it("refuses the browser's own target, a future done date, read-only roles and other organisations", async () => {
    expect((await record(coordinator, { occurrence: "C1.d1", action: "done", date: c1, target: "2000-01-01" })).status).toBe(400);
    expect((await record(coordinator, { occurrence: "C1.d1", action: "done", date: addDays(today, 2) })).status).toBe(400);
    expect((await record(auditor, { occurrence: "C1.d1", action: "done", date: c1 })).status).toBe(403);
    expect((await record(outsider, { occurrence: "C1.d1", action: "done", date: c1 })).status).toBe(404);
    expect((await record(coordinator, { occurrence: "C9.nope", action: "done", date: c1 })).status).toBe(404);
    const direct = await coordinator.db.from("participant_visits").insert([{ org_id: org, site_id: siteId, study_id: study.id, participant_id: pA,
      plan_version_id: versionId, occurrence_key: "C1.d1", visit_key: "d1", label: "x", status: "done" }]);
    expect(direct.error).not.toBeNull();
  });

  it("recording Cycle 1 Day 1 as done gives the next two visits (estimated, then projected)", async () => {
    const r = await record(coordinator, { occurrence: "C1.d1", action: "done", date: c1 });
    expect(r.status).toBe(200);
    expect(r.body.record).toMatchObject({ status: "done", done_on: c1, created_by: coordinator.id, label: "Cycle 1 · Day 1" });
    const a = (await list(coordinator)).body.participants.find((p: { id: string }) => p.id === pA);
    expect(a.next).toMatchObject({ key: "C2.d1", date: addDays(c1, 28), basis: "estimated", window_start: addDays(c1, 25), window_end: addDays(c1, 31) });
    expect(a.then).toMatchObject({ key: "C3.d1", date: addDays(c1, 56), basis: "projected" });
    const { data: au } = await admin().from("site360_audit_trail").select("action, new_value, actor_id").eq("entity_id", r.body.record.id);
    expect(au).toEqual([{ action: "Visit recorded as done", new_value: `Cycle 1 · Day 1: Done on ${c1}`, actor_id: coordinator.id }]);
  });

  it("booking outside the window needs a reason and is flagged; changing an appointment needs a reason (T-08)", async () => {
    const outside = addDays(c1, 35);
    expect((await record(coordinator, { occurrence: "C2.d1", action: "book", date: outside })).status).toBe(400);
    const b = await record(coordinator, { occurrence: "C2.d1", action: "book", date: outside, reason: "Participant travelling" });
    expect(b.status).toBe(200);
    expect(b.body).toMatchObject({ out_of_window: true, offer_deviation: false });
    expect((await row("C2.d1"))!.target_date).toBe(addDays(c1, 28)); // the protocol target is kept
    const inside = addDays(c1, 29);
    expect((await record(coordinator, { occurrence: "C2.d1", action: "book", date: inside, row_version: 1 })).status).toBe(400);
    expect((await record(coordinator, { occurrence: "C2.d1", action: "book", date: inside, row_version: 9, reason: "Moved" })).status).toBe(409);
    const moved = await record(coordinator, { occurrence: "C2.d1", action: "book", date: inside, row_version: 1, reason: "Moved back into window" });
    expect(moved.body).toMatchObject({ out_of_window: false, record: { appointment_date: inside, row_version: 2 } });
    const { data: au } = await admin().from("site360_audit_trail").select("action, old_value, new_value, reason").eq("entity_id", moved.body.record.id).order("created_at");
    expect(au!.map((x) => x.action)).toEqual(["Visit booked", "Visit appointment changed"]);
    expect(au![1]).toMatchObject({ old_value: `Cycle 2 · Day 1: Appointment ${outside}`, reason: "Moved back into window" });
    const a = (await list(coordinator)).body.participants.find((p: { id: string }) => p.id === pA);
    expect(a.next).toMatchObject({ key: "C2.d1", date: inside, basis: "booked" });
  });

  it("a prep note shows with the visit", async () => {
    const n = await record(coordinator, { occurrence: "C2.d1", action: "note", note: "Lab kit, call pharmacy", row_version: 2 });
    expect(n.status).toBe(200);
    const a = (await list(coordinator)).body.participants.find((p: { id: string }) => p.id === pA);
    expect(a.next.prep_note).toBe("Lab kit, call pharmacy");
  });

  it("missed needs a reason and offers a deviation; void puts the estimate back", async () => {
    expect((await record(coordinator, { occurrence: "C2.d1", action: "missed", row_version: 3 })).status).toBe(400);
    const m = await record(coordinator, { occurrence: "C2.d1", action: "missed", row_version: 3, reason: "No show" });
    expect(m.body).toMatchObject({ offer_deviation: true, record: { status: "missed" } });
    const v = await record(coordinator, { occurrence: "C2.d1", action: "void", row_version: 4, reason: "Entered for the wrong participant" });
    expect(v.body.record.voided_by).toBe(coordinator.id);
    expect(await row("C2.d1")).toBeNull();
    const a = (await list(coordinator)).body.participants.find((p: { id: string }) => p.id === pA);
    expect(a.next).toMatchObject({ key: "C2.d1", basis: "estimated" });
  });

  it("two saves at the same time make one record (T-11)", async () => {
    const d = addDays(c1, 28);
    const [x, y] = await Promise.all([
      record(coordinator, { occurrence: "C2.d1", action: "book", date: d }),
      record(coordinator, { occurrence: "C2.d1", action: "book", date: d }),
    ]);
    expect([x.status, y.status].sort()).toEqual([200, 409]);
    const { count } = await admin().from("participant_visits").select("id", { count: "exact", head: true }).eq("participant_id", pA).eq("occurrence_key", "C2.d1").is("voided_at", null);
    expect(count).toBe(1);
  });

  it("follow-up dates start from the end of treatment date", async () => {
    const eot = addDays(today, -5);
    expect((await record(coordinator, { participant: pB, occurrence: "V.eot", action: "done", date: eot })).status).toBe(200);
    const b = (await list(coordinator)).body.participants.find((p: { id: string }) => p.id === pB);
    expect(b.next).toMatchObject({ key: "F1.fu", label: "Survival call #1", date: addDays(eot, 30) });
    expect(b.then).toMatchObject({ key: "F2.fu", date: addDays(eot, 120) });
  });

  it("the full schedule of one participant is available, and other organisations can't read it", async () => {
    const r = await list(coordinator, `&participant=${pA}`);
    expect(r.body.participants).toHaveLength(1);
    expect(r.body.participants[0].occurrences.map((o: { key: string }) => o.key)).toContain("C1.d1");
    const o = await visits.GET(apiRequest(`/api/v1/site360/visits?study=${study.id}`, { token: outsider.token }));
    expect(o.status).toBe(404);
  });
});

// Fix 29 (D233, D234): the target and window come only from the server's single-use proof.
describe("visit window proof", () => {
  const proof = async (user: string, extra: Record<string, unknown> = {}) => (await admin().from("site360_visit_windows").insert([{
    org_id: org, user_id: user, participant_id: pA, plan_version_id: versionId, occurrence_key: "C4.d1", visit_key: "d1",
    label: "Cycle 4 · Day 1", target_date: addDays(c1, 84), window_start: addDays(c1, 81), window_end: addDays(c1, 87), ...extra,
  }]).select("id").single()).data!.id as string;
  const direct = (id: string | null, date = addDays(c1, 84)) => coordinator.db.rpc("site360_visit_record", { p_proof: id, p_participant: pA,
    p_occurrence: "C4.d1", p_action: "book", p_date: date, p_reason: "", p_note: "", p_row_version: null });

  it("the old function that took a window from the caller is gone", async () => {
    const r = await coordinator.db.rpc("site360_visit_record", { p_participant: pA, p_version: versionId, p_occurrence: "C4.d1",
      p_visit_key: "d1", p_label: "x", p_target: "2000-01-01", p_window_start: "2000-01-01", p_window_end: "2099-12-31",
      p_action: "book", p_date: addDays(c1, 70), p_reason: "", p_note: "", p_row_version: null });
    expect(r.error).not.toBeNull();
  });

  it("the browser can't read or write proofs", async () => {
    const w = await coordinator.db.from("site360_visit_windows").insert([{ org_id: org, user_id: coordinator.id, participant_id: pA,
      plan_version_id: versionId, occurrence_key: "C4.d1", visit_key: "d1", label: "x", window_start: "2000-01-01", window_end: "2099-12-31" }]);
    expect(w.error).not.toBeNull();
    await proof(coordinator.id);
    const r = await coordinator.db.from("site360_visit_windows").select("id");
    expect(r.error !== null || (r.data ?? []).length === 0).toBe(true);
  });

  it("a direct call needs a fresh proof of the caller's own, used once", async () => {
    expect((await direct(null)).error?.message).toBe("visit_proof_expired");
    expect((await direct(crypto.randomUUID())).error?.message).toBe("visit_proof_expired");
    expect((await direct(await proof(pi.id))).error?.message).toBe("visit_proof_expired");
    expect((await direct(await proof(coordinator.id, { created_at: new Date(Date.now() - 6 * 60_000).toISOString() }))).error?.message).toBe("visit_proof_expired");
    const id = await proof(coordinator.id);
    // Outside the proof's window: the reason rule applies, whatever the caller would like the window to be.
    expect((await direct(id, addDays(c1, 70))).error?.message).toBe("reason_required");
    const ok = await direct(id);  // a refused call rolls back, so its proof is still unused
    expect(ok.error).toBeNull();
    expect(ok.data).toMatchObject({ target_date: addDays(c1, 84), window_start: addDays(c1, 81), window_end: addDays(c1, 87), status: "booked" });
    expect((await direct(id)).error?.message).toBe("visit_proof_expired"); // used once
  });

  it("booking a visit that was marked missed needs a reason (N3)", async () => {
    const rv = async () => (await row("C4.d1"))!.row_version as number;
    expect((await record(coordinator, { occurrence: "C4.d1", action: "missed", row_version: await rv(), reason: "No show" })).status).toBe(200);
    expect((await record(coordinator, { occurrence: "C4.d1", action: "book", date: addDays(c1, 85), row_version: await rv() })).status).toBe(400);
    const b = await record(coordinator, { occurrence: "C4.d1", action: "book", date: addDays(c1, 85), row_version: await rv(), reason: "Rebooked after the missed visit" });
    expect(b.status).toBe(200);
    expect(b.body.record).toMatchObject({ status: "booked", appointment_date: addDays(c1, 85) });
  });
});
