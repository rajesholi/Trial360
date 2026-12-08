// ISF rebuild Phase 5 (docs/isf/plan.md): ISF access check (active roles and memberships only), restricted sections
// (records, versions, files, audit), training before filing, access review, storage rules. Rows stay behind on DEV.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, call, type TestUser } from "./fixtures";
import * as indexRoute from "@/app/api/v1/isf/index/route";
import * as controls from "@/app/api/v1/isf/index/[indexId]/controls/route";
import * as uploads from "@/app/api/v1/isf/uploads/route";
import * as records from "@/app/api/v1/isf/records/route";

const fx = new Fixtures();
const BUCKET = "isf-documents";
let org: string;
let siteId: string;
let study: { id: string; code: string };
let coordinator: TestUser;
let staff: TestUser;
let leaver: TestUser;
let indexId: string;
const itemId: Record<string, string> = {};
let consentDoc: string;
let consentPath: string;

async function upload(user: TestUser, content: string) {
  const staging = `${siteId}/staging/${user.id}/${fx.runId}-${Math.random().toString(36).slice(2)}/f.txt`;
  const { error } = await user.db.storage.from(BUCKET).upload(staging, new Blob([content], { type: "text/plain" }));
  if (error) throw error;
  return (await call(uploads.POST, { token: user.token, method: "POST", body: { site_id: siteId, study_id: study.id, staging_path: staging, file_name: "f.txt" } })).body.receipt_id as string;
}
const file = async (user: TestUser, code: string, content = `rec ${Math.random()}`) =>
  call(records.POST, { token: user.token, method: "POST", body: { item_id: itemId[code], receipt_id: await upload(user, content), title: `Record ${code}` } });
const ctl = (user: TestUser, body: unknown) => call(controls.POST, { token: user.token, method: "POST", body, params: { indexId } });
const read = (user: TestUser) => call(controls.GET as never, { token: user.token, params: { indexId } });

beforeAll(async () => {
  org = await fx.org("isfctl");
  coordinator = await fx.user("isfctl-coord", { orgId: org, role: "Site Coordinator" });
  staff = await fx.user("isfctl-cra", { orgId: org, role: "CRA" });
  leaver = await fx.user("isfctl-leaver", { orgId: org, role: "CRA" });
  study = await fx.study(org, "ISFCTL");
  await fx.member(org, study.id, staff, "CRA");
  await fx.member(org, study.id, leaver, "CRA");
  const { data, error } = await admin().from("sites").insert([{ org_id: org, site_name: `test-${fx.runId}`, site_code: "S07" }]).select("id").single();
  if (error) throw error;
  siteId = data.id;
  indexId = (await call(indexRoute.POST, { token: coordinator.token, method: "POST", body: { site_id: siteId, study_id: study.id } })).body.index_id;
  const { data: items } = await admin().from("isf_index_items").select("id, subartifact_code").eq("index_id", indexId)
    .in("subartifact_code", ["ISF_03.02.01-08", "ISF_05.02.01-02", "ISF_13.04.01-04"]);
  for (const i of items!) itemId[i.subartifact_code] = i.id;
});
afterAll(async () => {
  const { data } = await admin().from("isf_upload_receipts").select("path").eq("site_id", siteId);
  await admin().storage.from(BUCKET).remove((data ?? []).map((r) => r.path));
  await fx.cleanup();
});

describe("restricted sections", () => {
  it("restricts participant consent and unblinding to the PI and ISF owner by default", async () => {
    const res = await read(coordinator);
    expect(res.status).toBe(200);
    expect(res.body.restrictions.map((r: { section_code: string }) => r.section_code)).toEqual(["ISF_03.02", "ISF_13.04"]);
    expect(res.body.restrictions[0].allowed_roles).toEqual(["Investigator", "PI", "Site Coordinator"]);
  });

  it("lets the ISF owner file a signed consent; site staff can't", async () => {
    const ok = await file(coordinator, "ISF_03.02.01-08", "Signed ICF participant 001");
    expect(ok.status).toBe(201);
    consentDoc = ok.body.record_id;
    consentPath = (await admin().from("isf_documents").select("file_path").eq("id", consentDoc).single()).data!.file_path;
    const no = await file(staff, "ISF_03.02.01-08");
    expect(no.status).toBe(403);
    expect(no.body.error.message).toMatch(/restricted/);
  });

  it("hides the record, its versions, its file and its audit entries from site staff", async () => {
    expect((await staff.db.from("isf_documents").select("id").eq("id", consentDoc)).data).toEqual([]);
    expect((await staff.db.from("isf_document_versions").select("id").eq("document_id", consentDoc)).data).toEqual([]);
    expect((await staff.db.from("isf_audit_trail").select("id").eq("document_id", consentDoc)).data).toEqual([]);
    const { data: blob } = await staff.db.storage.from(BUCKET).download(consentPath);
    expect(blob).toBeNull();
    // The owner still sees all of it.
    expect((await coordinator.db.from("isf_documents").select("id").eq("id", consentDoc)).data).toHaveLength(1);
    expect((await coordinator.db.storage.from(BUCKET).download(consentPath)).data).not.toBeNull();
  });

  it("still shows unrestricted records to site staff, and their files", async () => {
    const res = await file(coordinator, "ISF_05.02.01-02");
    const path = (await admin().from("isf_documents").select("file_path").eq("id", res.body.record_id).single()).data!.file_path;
    expect((await staff.db.from("isf_documents").select("id").eq("id", res.body.record_id)).data).toHaveLength(1);
    expect((await staff.db.storage.from(BUCKET).download(path)).data).not.toBeNull();
  });

  it("refuses to restrict a section without the changer's own role, and site staff can't change it", async () => {
    const own = await ctl(coordinator, { action: "restrict", section_code: "ISF_03.02", active: true, roles: ["Investigator"], reason: "PI only" });
    expect(own.status).toBe(400);
    expect((await ctl(staff, { action: "restrict", section_code: "ISF_03.02", active: false, reason: "Open it" })).status).toBe(403);
  });

  it("opens the section to a role when the ISF owner adds it, with an audit entry", async () => {
    const res = await ctl(coordinator, { action: "restrict", section_code: "ISF_03.02", active: true, roles: ["Site Coordinator", "Investigator", "CRA"], reason: "Monitor checks consent" });
    expect(res.status).toBe(200);
    expect((await staff.db.from("isf_documents").select("id").eq("id", consentDoc)).data).toHaveLength(1);
    const { data } = await admin().from("isf_audit_trail").select("previous_value, new_value").eq("org_id", org).eq("action", "ISF section restriction set: ISF_03.02").single();
    expect(data).toEqual({ previous_value: "Investigator, PI, Site Coordinator", new_value: "CRA, Investigator, Site Coordinator" });
    await ctl(coordinator, { action: "restrict", section_code: "ISF_03.02", active: true, roles: ["Site Coordinator", "Investigator", "PI"], reason: "Back to default" });
  });
});

describe("ISF access check", () => {
  it("drops a study member whose membership is deactivated or expired", async () => {
    expect((await leaver.db.from("isf_indexes").select("id").eq("id", indexId)).data).toHaveLength(1);
    await admin().from("study_members").update({ is_active: false, deactivated_at: new Date().toISOString() }).eq("user_id", leaver.id);
    expect((await leaver.db.from("isf_indexes").select("id").eq("id", indexId)).data).toEqual([]);
    // An end date must be in the future when set, so set one a moment ahead and let it pass.
    const re = await admin().from("study_members").update({ is_active: true, deactivated_at: null, expires_at: new Date(Date.now() + 3000).toISOString() }).eq("user_id", leaver.id);
    if (re.error) throw re.error;
    // The database judges expiry by its own clock, which can differ from this machine's by a few seconds: wait for it.
    let seen: unknown[] | null = null;
    for (let i = 0; i < 15; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      seen = (await leaver.db.from("isf_indexes").select("id").eq("id", indexId)).data;
      if (seen?.length === 0) break;
    }
    expect(seen).toEqual([]);
  });

  it("lists everyone let in by role or membership, and why someone no longer has access", async () => {
    const res = await read(coordinator);
    const byEmail = Object.fromEntries(res.body.people.map((p: { email: string }) => [p.email, p]));
    expect(byEmail[coordinator.email]).toMatchObject({ via: "organisation role", has_access: true });
    expect(byEmail[staff.email]).toMatchObject({ via: "study member", has_access: true, role: "CRA" });
    expect(byEmail[leaver.email]).toMatchObject({ has_access: false, reason: "membership expired" });
  });

  it("drops a user whose role in the organisation is switched off", async () => {
    await admin().from("user_roles").update({ is_active: false }).eq("user_id", leaver.id);
    await admin().from("study_members").update({ expires_at: null }).eq("user_id", leaver.id);
    expect((await leaver.db.from("isf_indexes").select("id").eq("id", indexId)).data).toEqual([]);
  });
});

describe("training before filing", () => {
  it("can't be required until the person requiring it is trained", async () => {
    const res = await ctl(coordinator, { action: "training_required", required: true, reason: "ISF Plan 6" });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/Record your own ISF training first/);
  });

  it("is recorded by the ISF owner for people with access only", async () => {
    expect((await ctl(coordinator, { action: "record_training", user_id: leaver.id, topic: "ISF Plan v1", trained_on: "2026-10-01" })).status).toBe(400);
    expect((await ctl(staff, { action: "record_training", user_id: staff.id, topic: "ISF Plan v1", trained_on: "2026-10-01" })).status).toBe(403);
    const ok = await ctl(coordinator, { action: "record_training", user_id: coordinator.id, topic: "ISF Plan v1 and ISF360 use", trained_on: "2026-10-01" });
    expect(ok.status).toBe(200);
    expect((await ctl(coordinator, { action: "training_required", required: true, reason: "ISF Plan 6" })).status).toBe(200);
  });

  it("stops untrained people filing, until their training is recorded", async () => {
    const no = await file(staff, "ISF_05.02.01-02");
    expect(no.status).toBe(403);
    expect(no.body.error.message).toMatch(/ISF training must be recorded/);
    const t = await ctl(coordinator, { action: "record_training", user_id: staff.id, topic: "ISF Plan v1", trained_on: "2026-10-02", valid_until: "2027-10-01" });
    expect((await file(staff, "ISF_05.02.01-02")).status).toBe(201);
    const people = (await read(coordinator)).body.people;
    expect(people.find((p: { email: string }) => p.email === staff.email)).toMatchObject({ trained_on: "2026-10-02", valid_until: "2027-10-01" });
    // Withdrawn training blocks filing again; the record itself can't be edited.
    expect((await ctl(coordinator, { action: "revoke_training", training_id: t.body.result, reason: "Recorded for the wrong person" })).status).toBe(200);
    expect((await file(staff, "ISF_05.02.01-02")).status).toBe(403);
    const edit = await admin().from("isf_training_records").update({ trained_on: "2026-01-01" }).eq("id", t.body.result);
    expect(edit.error?.message).toMatch(/can only be withdrawn/);
  });
});

describe("access review", () => {
  it("needs notes, keeps a snapshot of who had access, and sets the next due date", async () => {
    expect((await ctl(coordinator, { action: "access_review", notes: "ok" })).status).toBe(400);
    const res = await ctl(coordinator, { action: "access_review", notes: "Checked delegation log; leaver already removed" });
    expect(res.status).toBe(200);
    const { data } = await admin().from("isf_access_reviews").select("people, next_due, reviewed_by").eq("id", res.body.result).single();
    expect(data!.reviewed_by).toBe(coordinator.id);
    expect(data!.people.map((p: { email: string }) => p.email)).toEqual(expect.arrayContaining([coordinator.email, staff.email]));
    const due = new Date(); due.setUTCMonth(due.getUTCMonth() + 6);
    expect(Math.abs(new Date(data!.next_due).getTime() - due.getTime())).toBeLessThan(3 * 86_400_000);
    expect((await read(coordinator)).body.next_review_due).toBe(data!.next_due);
    expect((await admin().from("isf_access_reviews").delete().eq("id", res.body.result)).error?.message).toMatch(/append-only/);
  });
});

describe("storage", () => {
  it("lets users upload only into their own staging folder", async () => {
    const other = await staff.db.storage.from(BUCKET).upload(`${siteId}/staging/${coordinator.id}/x.txt`, new Blob(["x"]));
    expect(other.error).not.toBeNull();
    const direct = await staff.db.storage.from(BUCKET).upload(`${siteId}/${study.id}/records/x.txt`, new Blob(["x"]));
    expect(direct.error).not.toBeNull();
  });
});
