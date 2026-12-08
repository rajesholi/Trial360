// Part 65b (docs/part65-plan.md): consent tracking, re-consent and withdrawal type in Site360 (DEV only).
// The consent form must be an Approved ISF Blank Forms record of the same site and study; dates are checked; first
// consent is initial, later ones need a reason; re-consent requests are ticked by the site and closed by the matching
// consent; soft delete only (a guard refuses deletes and edits); users can't write the tables directly; withdrawal
// kinds; checks for consent gaps; every step audited in the chained Participant360 trail. Consent rows stay on DEV.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, apiRequest, call, type TestUser } from "./fixtures";
import * as indexRoute from "@/app/api/v1/isf/index/route";
import * as uploads from "@/app/api/v1/isf/uploads/route";
import * as records from "@/app/api/v1/isf/records/route";
import * as consents from "@/app/api/v1/site360/consents/route";
import * as reconsent from "@/app/api/v1/site360/consents/reconsent/route";
import * as cancelFlag from "@/app/api/v1/site360/consents/reconsent/[flagId]/cancel/route";
import * as voidConsent from "@/app/api/v1/site360/consents/[consentId]/void/route";
import * as addParticipant from "@/app/api/v1/site360/participants/route";
import * as withdraw from "@/app/api/v1/site360/participants/withdraw/route";
import * as checks from "@/app/api/v1/site360/participants/[participantId]/consent-checks/route";
import { POST as setStatus } from "@/app/api/v1/site360/participants/status/route";

const fx = new Fixtures();
const BUCKET = "isf-documents";
let org: string;
let otherOrg: string;
let siteId: string;
let study: { id: string; code: string };
let coordinator: TestUser;
let outsider: TestUser;
const itemId: Record<string, string> = {};
let icfV1: string;
let icfV2: string;
let draftIcf: string;
let signedIcf: string;
const today = new Date().toISOString().slice(0, 10);
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

async function upload(user: TestUser, content: string) {
  const staging = `${siteId}/staging/${user.id}/${fx.runId}-${Math.random().toString(36).slice(2)}/f.txt`;
  const { error } = await user.db.storage.from(BUCKET).upload(staging, new Blob([content], { type: "text/plain" }));
  if (error) throw error;
  return (await call(uploads.POST, { token: user.token, method: "POST", body: { site_id: siteId, study_id: study.id, staging_path: staging, file_name: "f.txt" } })).body.receipt_id as string;
}
async function file(code: string, title: string) {
  const res = await call(records.POST, { token: coordinator.token, method: "POST", body: { item_id: itemId[code], receipt_id: await upload(coordinator, title), title } });
  expect(res.status).toBe(201);
  return res.body.record_id as string;
}
const enroll = (token: string, code: string, consent: Record<string, unknown>) => call(addParticipant.POST, { token, method: "POST", body: {
  site_id: siteId, study_id: study.id, participant_code: `${code}-${fx.runId}`, full_name: `Test ${code}`, email: `c65-${code.toLowerCase()}-${fx.runId}@example.test`,
  consent: { form_id: icfV1, signed_on: daysAgo(2), consent_by: "Casey Coord", ...consent } } });
const record = (body: Record<string, unknown>) => call(consents.POST, { token: coordinator.token, method: "POST", body: { signed_on: today, consent_by: "Casey Coord", ...body } });
const consentRows = async (pid: string) => (await admin().from("participant_consents").select("*").eq("participant_id", pid).order("created_at")).data!;

beforeAll(async () => {
  org = await fx.org("c65", "Site");
  otherOrg = await fx.org("c65-other", "Site");
  coordinator = await fx.user("c65-coord", { orgId: org, role: "Site Coordinator" });
  outsider = await fx.user("c65-out", { orgId: otherOrg, role: "Site Coordinator" });
  study = await fx.study(org, "C65");
  const { data, error } = await admin().from("sites").insert([{ org_id: org, site_name: `test-${fx.runId}`, site_code: "S65" }]).select("id").single();
  if (error) throw error;
  siteId = data.id;
  const link = await admin().from("site_studies").insert([{ site_id: siteId, study_id: study.id, org_id: org, status: "Active" }]);
  if (link.error) throw link.error;
  const indexId = (await call(indexRoute.POST, { token: coordinator.token, method: "POST", body: { site_id: siteId, study_id: study.id } })).body.index_id;
  const { data: items } = await admin().from("isf_index_items").select("id, subartifact_code").eq("index_id", indexId)
    .in("subartifact_code", ["ISF_03.03.01-01", "ISF_03.03.01-06", "ISF_03.02.01-08"]);
  for (const i of items!) itemId[i.subartifact_code] = i.id;

  icfV1 = await file("ISF_03.03.01-01", "Main ICF");
  icfV2 = await file("ISF_03.03.01-06", "Main ICF amendment 2");
  draftIcf = await file("ISF_03.03.01-01", "Main ICF draft");
  signedIcf = await file("ISF_03.02.01-08", "Signed ICF 001");
  // Approval is an e-signature in the product; the fixture sets it directly (service role, DEV only).
  await admin().from("isf_documents").update({ status: "Approved", version: "1.0", effective_date: "2026-01-01" }).eq("id", icfV1);
  await admin().from("isf_documents").update({ status: "Approved", version: "2.0", effective_date: daysAgo(1) }).eq("id", icfV2);
  await admin().from("isf_documents").update({ status: "Approved" }).eq("id", signedIcf);
});
afterAll(async () => {
  const { data } = await admin().from("isf_upload_receipts").select("path").eq("site_id", siteId);
  await admin().storage.from(BUCKET).remove((data ?? []).map((r) => r.path));
  await fx.cleanup();
});

describe("Consent forms come from the ISF", () => {
  it("lists only Approved Blank Forms records of this site and study", async () => {
    const res = await consents.GET(apiRequest(`/api/v1/site360/consents?site_id=${siteId}&study_id=${study.id}`, { token: coordinator.token }));
    expect(res.status).toBe(200);
    const body = await res.json();
    const ids = (body.forms as { id: string }[]).map((f) => f.id).sort();
    expect(ids).toEqual([icfV1, icfV2].sort());
  });
});

describe("Adding a participant with consent", () => {
  let pid: string;
  it("creates the participant in Screening and the initial consent, both audited with who did it", async () => {
    const res = await enroll(coordinator.token, "A", {});
    expect(res.status).toBe(201);
    pid = res.body.id;
    const { data: p } = await admin().from("participants").select("status, site_id, org_id").eq("id", pid).single();
    expect(p).toMatchObject({ status: "screening", site_id: siteId, org_id: org });
    const rows = await consentRows(pid);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "initial", isf_document_id: icfV1, form_title: "Main ICF", form_version: "1.0",
      signed_on: daysAgo(2), consent_by: "Casey Coord", created_by: coordinator.id });
    const { data: audit } = await admin().from("p360_audit_trail").select("action, actor_id").eq("participant_id", pid).order("created_at");
    expect(audit!.map((a) => a.action)).toEqual(["Participant added", "Consent recorded"]);
    expect(audit!.every((a) => a.actor_id === coordinator.id)).toBe(true);
  });

  it("refuses a draft form, a signed-consent record, a future date, a date before the form took effect, and a used code", async () => {
    expect((await enroll(coordinator.token, "B1", { form_id: draftIcf })).status).toBe(400);
    expect((await enroll(coordinator.token, "B2", { form_id: signedIcf })).status).toBe(400);
    const tomorrow = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    expect((await enroll(coordinator.token, "B3", { signed_on: tomorrow })).status).toBe(400);
    expect((await enroll(coordinator.token, "B4", { signed_on: "2025-12-31" })).status).toBe(400);
    expect((await enroll(coordinator.token, "A", {})).status).toBe(409);
    const { count } = await admin().from("participants").select("id", { count: "exact", head: true }).eq("site_id", siteId).like("participant_code", "B%");
    expect(count).toBe(0);
  });

  it("another organisation can't add participants to this site", async () => {
    expect((await enroll(outsider.token, "Z", {})).status).toBe(404);
  });

  it("a later consent is a re-consent and needs a reason", async () => {
    expect((await record({ participant_id: pid, form_id: icfV2 })).status).toBe(400);
    const res = await record({ participant_id: pid, form_id: icfV2, reason: "Amendment 2 approved by the IRB" });
    expect(res.status).toBe(201);
    const rows = await consentRows(pid);
    expect(rows.map((r) => r.kind)).toEqual(["initial", "reconsent"]);
  });
});

describe("Re-consent requests", () => {
  let active: string;
  let ended: string;
  it("flags only the ticked participants, skips who already signed, and refuses ended participants", async () => {
    active = (await enroll(coordinator.token, "R1", {})).body.id;
    ended = (await enroll(coordinator.token, "R2", {})).body.id;
    await admin().from("participants").update({ status: "completed" }).eq("id", ended);
    const signedV2 = (await enroll(coordinator.token, "R3", { form_id: icfV2, signed_on: today })).body.id;

    const flag = (ids: string[]) => call(reconsent.POST, { token: coordinator.token, method: "POST", body: {
      site_id: siteId, study_id: study.id, form_id: icfV2, participant_ids: ids, reason: "IRB: all active participants re-consent" } });
    expect((await flag([ended])).status).toBe(409);
    const res = await flag([active, signedV2]);
    expect(res.status).toBe(201);
    expect(res.body.flagged).toBe(1);
    expect((await flag([active])).body.flagged).toBe(0);
  });

  it("is closed by the matching consent", async () => {
    const res = await record({ participant_id: active, form_id: icfV2, reason: "Re-consent to amendment 2" });
    expect(res.status).toBe(201);
    const { data: f } = await admin().from("participant_reconsent_flags").select("resolved_consent_id, resolved_at").eq("participant_id", active).single();
    expect(f!.resolved_consent_id).toBe(res.body.id);
    expect(f!.resolved_at).not.toBeNull();
  });

  it("can be cancelled with a reason, once", async () => {
    const other = (await enroll(coordinator.token, "R4", {})).body.id;
    await call(reconsent.POST, { token: coordinator.token, method: "POST", body: { site_id: siteId, study_id: study.id, form_id: icfV2, participant_ids: [other], reason: "IRB letter" } });
    const { data: f } = await admin().from("participant_reconsent_flags").select("id").eq("participant_id", other).single();
    const cancel = (reason: string) => call(cancelFlag.POST, { token: coordinator.token, method: "POST", params: { flagId: f!.id }, body: { reason } });
    expect((await cancel(" ")).status).toBe(400);
    expect((await cancel("Ticked by mistake")).status).toBe(200);
    expect((await cancel("again")).status).toBe(404);
  });
});

describe("Records are protected", () => {
  it("soft delete only: marked as entered in error with a reason; no edits, no deletes, no direct writes", async () => {
    const pid = (await enroll(coordinator.token, "V1", {})).body.id;
    const [c] = await consentRows(pid);
    const voidIt = (reason: string) => call(voidConsent.POST, { token: coordinator.token, method: "POST", params: { consentId: c.id }, body: { reason } });
    expect((await voidIt("x")).status).toBe(400);
    expect((await voidIt("Wrong participant chosen")).status).toBe(200);
    const [after] = await consentRows(pid);
    expect(after.deleted_at).not.toBeNull();
    expect(after.deletion_reason).toBe("Wrong participant chosen");

    const edit = await admin().from("participant_consents").update({ signed_on: "2026-02-02" }).eq("id", c.id);
    expect(edit.error).not.toBeNull();
    const del = await admin().from("participant_consents").delete().eq("id", c.id);
    expect(del.error).not.toBeNull();
    const direct = await coordinator.db.from("participant_consents").insert([{ org_id: org, site_id: siteId, study_id: study.id, participant_id: pid,
      isf_document_id: icfV1, form_version_no: 1, form_title: "x", form_version: "x", signed_on: today, consent_by: "x", kind: "initial" }]);
    expect(direct.error).not.toBeNull();
  });

  it("another organisation sees no consent records", async () => {
    const { data } = await outsider.db.from("participant_consents").select("id").eq("site_id", siteId);
    expect(data ?? []).toHaveLength(0);
  });
});

describe("Withdrawal kinds", () => {
  it("stopping treatment keeps the participant in Follow-up; withdrawing consent ends it and closes open re-consent requests", async () => {
    const pid = (await enroll(coordinator.token, "W1", {})).body.id;
    await admin().from("participants").update({ status: "active" }).eq("id", pid);
    const go = (type: string, reason = "Participant decision at visit 4") =>
      call(withdraw.POST, { token: coordinator.token, method: "POST", body: { participant_id: pid, type, reason } });

    const a = await go("treatment_stopped");
    expect(a.status).toBe(200);
    expect(a.body).toMatchObject({ status: "follow_up", withdrawal_type: "treatment_stopped", withdrawn_at: null });

    await call(reconsent.POST, { token: coordinator.token, method: "POST", body: { site_id: siteId, study_id: study.id, form_id: icfV2, participant_ids: [pid], reason: "IRB letter" } });
    const b = await go("consent_withdrawn");
    expect(b.status).toBe(200);
    expect(b.body.status).toBe("withdrawn");
    expect(b.body.withdrawn_at).not.toBeNull();
    const { data: f } = await admin().from("participant_reconsent_flags").select("cancelled_at, cancel_reason").eq("participant_id", pid).single();
    expect(f).toMatchObject({ cancel_reason: "Participant withdrew consent" });
    expect((await go("treatment_stopped")).status).toBe(409);
  });

  it("the plain status change no longer withdraws (the kind must be recorded)", async () => {
    const pid = (await enroll(coordinator.token, "W2", {})).body.id;
    const r = await call(setStatus, { token: coordinator.token, method: "POST", body: { participant_id: pid, status: "withdrawn", reason: "Moved away" } });
    expect(r.status).toBe(400);
    expect((await admin().from("participants").select("status").eq("id", pid).single()).data!.status).toBe("screening");
  });
});

describe("Consent checks", () => {
  it("flags no consent, and enrolment before the first consent", async () => {
    const { data: bare } = await admin().from("participants").insert([{ org_id: org, study_id: study.id, site_id: siteId, participant_code: `K1-${fx.runId}`, status: "enrolled" }]).select("id").single();
    const r1 = await call(checks.GET, { token: coordinator.token, params: { participantId: bare!.id } });
    expect(r1.status).toBe(200);
    expect(r1.body.checks.map((c: { kind: string }) => c.kind)).toEqual(["no_consent"]);

    const pid = (await enroll(coordinator.token, "K2", {})).body.id;
    await admin().from("participants").update({ status: "enrolled", enrolled_at: new Date(Date.now() - 10 * 86_400_000).toISOString() }).eq("id", pid);
    const r2 = await call(checks.GET, { token: coordinator.token, params: { participantId: pid } });
    expect(r2.body.checks.map((c: { kind: string }) => c.kind)).toEqual(["enrolled_before_consent"]);

    expect((await call(checks.GET, { token: outsider.token, params: { participantId: pid } })).status).toBe(404);
  });

  it("the organisation's audit chain is intact", async () => {
    const { data, error } = await admin().rpc("verify_p360_audit_chain", { p_org_id: org });
    expect(error).toBeNull();
    expect((data ?? []).length).toBeGreaterThan(0);
    expect((data ?? []).every((x: { is_valid: boolean }) => x.is_valid)).toBe(true);
  });
});
