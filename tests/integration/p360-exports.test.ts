// Part 53: Participant360 data out and KPIs (DEV only). Certified copy has every section, both values of a corrected
// answer, manifest checksums that match the files and the chain check; the study CSV has codes only and the formula
// guard; site staff can export, a participant or another organisation can't; exports are audited; KPI figures.
// Requirements (Participant360 URS, docs/participant360/validation/requirements.csv): PTP-04, PTP-37, PTP-38, PTP-39, PTP-41
import JSZip from "jszip";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, apiRequest, call, type TestUser } from "./fixtures";
import * as copyRoute from "@/app/api/v1/p360/exports/participant/[id]/route";
import * as studyRoute from "@/app/api/v1/p360/exports/study/[id]/route";
import * as reports from "@/app/api/v1/p360/reports/route";
import * as corrections from "@/app/api/v1/p360/corrections/route";
import { csvCell, sha256 } from "@/lib/p360/exports";

const fx = new Fixtures();
let org: string;
let otherOrg: string;
let study: { id: string; code: string };
let coordinator: TestUser;
let inv1: TestUser;
let inv2: TestUser;
let outsider: TestUser;
let patient: TestUser;
let instrumentId: string;
let versionId: string;
let pid: string;
const act: Record<string, string> = {};
const resp: Record<string, string> = {};
const days = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();
const SECRET_NAME = "Zelda Quartermaine";

const getCopy = (u: TestUser, id = pid) => copyRoute.GET(apiRequest(`/api/v1/p360/exports/participant/${id}`, { token: u.token }), { params: Promise.resolve({ id }) });
const getStudy = (u: TestUser, id = study.id) => studyRoute.GET(apiRequest(`/api/v1/p360/exports/study/${id}`, { token: u.token }), { params: Promise.resolve({ id }) });
async function getReports(u: TestUser) {
  const res = await reports.GET(apiRequest(`/api/v1/p360/reports?study=${study.id}`, { token: u.token }));
  return { status: res.status, body: await res.json() };
}
async function window(key: string, startD: number, status: string, payload?: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  const a = await admin().from("participant_activities").insert([{ participant_id: pid, study_id: study.id, instrument_version_id: versionId, activity_type: "diary",
    status, window_start: days(startD), window_end: days(startD + 0.25), missing_at: status === "missing" ? days(startD + 0.3) : null,
    completed_at: status === "completed" ? days(startD + 0.1) : null }]).select("id").single();
  if (a.error) throw a.error;
  act[key] = a.data.id;
  if (payload) {
    const r = await admin().from("participant_responses").insert([{ participant_id: pid, activity_id: a.data.id, instrument_version_id: versionId,
      payload, entered_at_device: days(startD + 0.1), received_at_server: days(startD + 0.1), ...extra }]).select("id").single();
    if (r.error) throw r.error;
    resp[key] = r.data.id;
  }
}

beforeAll(async () => {
  org = await fx.org("p53-site", "Site");
  otherOrg = await fx.org("p53-other", "Site");
  study = await fx.study(org, "p53");
  coordinator = await fx.user("p53-coord", { orgId: org, role: "Site Coordinator" });
  inv1 = await fx.user("p53-inv1", { orgId: org, role: "Investigator" });
  inv2 = await fx.user("p53-inv2", { orgId: org, role: "Investigator" });
  outsider = await fx.user("p53-out", { orgId: otherOrg, role: "Site Coordinator" });
  patient = await fx.user("p53-patient");
  await fx.member(org, study.id, inv1, "Investigator");
  await fx.member(org, study.id, inv2, "Investigator");
  const ins = await admin().from("instruments").insert([{ org_id: org, name: `Pain diary ${fx.runId}` }]).select("id").single();
  if (ins.error) throw ins.error;
  instrumentId = ins.data.id;
  const ver = await admin().from("instrument_versions").insert([{ instrument_id: instrumentId, version_label: "1" }]).select("id").single();
  if (ver.error) throw ver.error;
  versionId = ver.data.id;
  const ap = await admin().rpc("p360_apply_questionnaire", { p_version: versionId, p_q: { resourceType: "Questionnaire", item: [
    { linkId: "pain", type: "integer", required: true, text: "Pain today (0 to 10)", extension: [
      { url: "http://hl7.org/fhir/StructureDefinition/minValue", valueInteger: 0 }, { url: "http://hl7.org/fhir/StructureDefinition/maxValue", valueInteger: 10 }] },
    { linkId: "comment", type: "string", required: false, text: "Anything else?" }] } });
  if (ap.error) throw ap.error;
  await admin().from("instrument_versions").update({ status: "published", published_at: new Date().toISOString() }).eq("id", versionId);
  const p = await admin().from("participants").insert([{ org_id: org, study_id: study.id, participant_code: `X-${fx.runId}`, full_name: SECRET_NAME,
    email: patient.email, status: "enrolled", enrolled_at: days(-20) }]).select("id").single();
  if (p.error) throw p.error;
  pid = p.data.id;
  const acct = await admin().from("p360_accounts").insert([{ org_id: org, participant_id: pid, auth_user_id: patient.id, status: "active", activated_at: days(-19) }]);
  if (acct.error) throw acct.error;
  await window("one", -3, "completed", { pain: 8, comment: "=HYPERLINK(\"http://x\")" });
  await window("two", -2, "completed", { pain: 2 }, { entry_source: "site", entered_by: coordinator.id, site_source: "paper", site_note: "Called Jane Doe at home" });
  await window("missed", -1.5, "missing");
  const fu = await coordinator.db.rpc("p360_record_followup", { p_activity: act.missed, p_reason: "forgot", p_method: "phone", p_note: "Spoke to the participant" });
  if (fu.error) throw fu.error;
  // An approved correction on the first entry: 8 becomes 3.
  const today = new Date().toISOString().slice(0, 10);
  const r = await call(corrections.POST, { token: patient.token, method: "POST", body: { response_id: resp.one, changes: { pain: 3 }, reason: "Tapped 8, meant 3", noticed_on: today } });
  if (r.status !== 201) throw new Error(`correction ${JSON.stringify(r.body)}`);
  const d = await call(corrections.PUT, { token: inv1.token, method: "PUT", body: { correction_id: r.body.id, decision: "approve" } });
  if (d.status !== 200) throw new Error(`decide ${JSON.stringify(d.body)}`);
});

afterAll(async () => {
  const db = admin();
  await db.from("participant_response_corrections").delete().eq("participant_id", pid);
  for (const t of ["p360_followups", "p360_audit_trail", "p360_accounts", "participant_notifications", "participant_responses", "participant_activities"]) await db.from(t).delete().eq("participant_id", pid);
  await db.from("participants").delete().eq("id", pid);
  if (versionId) { await db.from("instrument_items").delete().eq("instrument_version_id", versionId); await db.from("instrument_versions").delete().eq("id", versionId); }
  if (instrumentId) await db.from("instruments").delete().eq("id", instrumentId);
  await db.from("p360_study_settings").delete().eq("study_id", study.id);
  await db.from("p360_audit_trail").delete().eq("org_id", org);
  await fx.cleanup();
});

describe("certified copy", () => {
  let zip: JSZip;
  let header = "";
  let bytes: Uint8Array;

  it("downloads as a ZIP for a Coordinator, with the checksum in a header", async () => {
    const res = await getCopy(coordinator);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/zip");
    bytes = new Uint8Array(await res.arrayBuffer());
    header = res.headers.get("X-Content-SHA256") ?? "";
    expect(header).toBe(sha256(bytes));
    zip = await JSZip.loadAsync(bytes);
  });

  it("the manifest lists every file with a matching checksum, and the chain check", async () => {
    const manifest = JSON.parse(await zip.file("manifest.json")!.async("string"));
    expect(manifest).toMatchObject({ participant_code: `X-${fx.runId}`, audit_chain_valid: true, generated_by: coordinator.email });
    const names = manifest.files.map((f: { file: string }) => f.file).sort();
    expect(names).toEqual(["README.txt", "alerts.csv", "audit_trail.csv", "corrections.csv", "entries.csv", "followups.csv", "pi_reviews.csv", "reminders.csv", "windows.csv"]);
    for (const f of manifest.files) expect(sha256(await zip.file(f.file)!.async("uint8array"))).toBe(f.sha256);
  });

  it("entries show the original and the answer in force; windows, follow-ups and corrections are there", async () => {
    const entries = await zip.file("entries.csv")!.async("string");
    const painRow = entries.split("\r\n").find((l) => l.includes(resp.one) && l.includes(",pain,"))!;
    expect(painRow).toContain(",8,3,true");
    expect(entries).toContain(",paper,");
    expect((await zip.file("windows.csv")!.async("string")).split("\r\n").filter((l) => l.includes(",missing,")).length).toBe(1);
    expect(await zip.file("followups.csv")!.async("string")).toContain("Spoke to the participant");
    expect(await zip.file("corrections.csv")!.async("string")).toContain("Tapped 8, meant 3");
    const audit = await zip.file("audit_trail.csv")!.async("string");
    expect(audit).toContain("Correction approved");
    expect(audit).not.toContain(SECRET_NAME);
  });

  it("is audited with the ZIP's checksum", async () => {
    const { data } = await admin().from("p360_audit_trail").select("detail").eq("participant_id", pid).eq("action", "Certified copy generated");
    expect((data ?? []).map((d) => (d.detail as { sha256: string }).sha256)).toContain(header);
  });

  it("an Investigator can; a participant or another organisation can't", async () => {
    expect((await getCopy(inv1)).status).toBe(200);
    expect((await getCopy(patient)).status).not.toBe(200);
    expect((await getCopy(outsider)).status).toBe(404);
  });
});

describe("study export", () => {
  it("has codes only, both values of a correction, the missed window, and the formula guard", async () => {
    const res = await getStudy(coordinator);
    expect(res.status).toBe(200);
    const bytes = new Uint8Array(await res.arrayBuffer());
    // The checksum is of the exact bytes downloaded, starting with the UTF-8 BOM (EF BB BF) so Excel opens it as UTF-8.
    expect(res.headers.get("X-Content-SHA256")).toBe(sha256(bytes));
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const csv = new TextDecoder().decode(bytes);
    expect(csv).toContain(`X-${fx.runId}`);
    for (const secret of [SECRET_NAME, patient.email, "Jane Doe", "Spoke to the participant"]) expect(csv).not.toContain(secret);
    const lines = csv.split("\r\n");
    expect(lines.find((l) => l.includes(",pain,") && l.endsWith(",3,8,true"))).toBeTruthy();
    expect(lines.filter((l) => l.includes(",missing,")).length).toBe(1);
    expect(csv).toContain(`"'=HYPERLINK(""http://x"")"`);
  });

  it("is audited; a participant or another organisation can't export", async () => {
    const { data } = await admin().from("p360_audit_trail").select("detail").eq("study_id", study.id).eq("action", "Study data exported");
    expect((data ?? []).length).toBeGreaterThan(0);
    expect((await getStudy(patient)).status).not.toBe(200);
    expect((await getStudy(outsider)).status).toBe(404);
  });

  it("the CSV guard quotes and neutralises formulas", () => {
    expect(csvCell("=1+1")).toBe("'=1+1");
    expect(csvCell("-2")).toBe("'-2");
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
    expect(csvCell(null)).toBe("");
    expect(csvCell(3)).toBe("3");
  });
});

describe("reports", () => {
  it("KPIs are counted on the server and exports are listed", async () => {
    const r = await getReports(inv1);
    expect(r.status).toBe(200);
    const closed = r.body.kpis.weeks.reduce((n: number, w: { closed: number }) => n + w.closed, 0);
    const done = r.body.kpis.weeks.reduce((n: number, w: { completed: number }) => n + w.completed, 0);
    expect([done, closed]).toEqual([2, 3]);
    expect(r.body.kpis.followup).toEqual({ on_time: 1, late: 0, waiting: 0 });
    expect(r.body.kpis.corrections).toMatchObject({ decided: 1, waiting: 0 });
    expect(r.body.exports.map((x: { action: string }) => x.action)).toEqual(expect.arrayContaining(["Certified copy generated", "Study data exported"]));
    expect(r.body.participants.map((p: { participant_code: string }) => p.participant_code)).toEqual([`X-${fx.runId}`]);
    expect((await getReports(outsider)).status).toBe(404);
  });

  it("the audit chain is intact", async () => {
    const { data, error } = await admin().rpc("verify_p360_audit_chain", { p_org_id: org });
    expect(error).toBeNull();
    expect((data ?? []).every((x: { is_valid: boolean }) => x.is_valid)).toBe(true);
  });
});
