// Part 24: more indexing fields and the timeline step (IDX-04, IDX-07), preview link (IDX-01), idle sign-out setting
// (PLT-06), scheduled integrity re-check (DI-07), Super User and Trial Administrator (USR-02, USR-03), activity (PLT-04).
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as intake from "@/app/api/v1/studies/[studyId]/intake/route";
import * as intakeItem from "@/app/api/v1/studies/[studyId]/intake/[itemId]/route";
import * as fileItem from "@/app/api/v1/studies/[studyId]/intake/[itemId]/file/route";
import * as preview from "@/app/api/v1/studies/[studyId]/intake/[itemId]/preview/route";
import * as rules from "@/app/api/v1/field-rules/route";
import * as security from "@/app/api/v1/security-settings/route";
import * as activity from "@/app/api/v1/activity/route";
import * as docRoute from "@/app/api/v1/documents/[documentId]/route";
import { recheckFiles } from "@/lib/api/files";
import { Fixtures, admin, call, type TestUser } from "./fixtures";

const fx = new Fixtures();
let org: string;
let lead: TestUser, cra: TestUser, superUser: TestUser, trialAdmin: TestUser, outsider: TestUser;
let study: { id: string; code: string }, other: { id: string; code: string };
let artifact: string;
let milestone: string, otherMilestone: string;
let item: { id: string; row_version: number };
let docId: string;
const paths: string[] = [];
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

async function storeAndReceive(label: string) {
  const bytes = new TextEncoder().encode(`%PDF-1.4\n% part24 ${label} ${fx.runId}\n`);
  const hash = sha(bytes);
  const path = `${org}/${study.code}/${hash}.pdf`;
  await lead.db.storage.from("Documents").upload(path, bytes);
  paths.push(path);
  const r = await call(intake.POST, { token: lead.token, method: "POST", params: { studyId: study.id }, body: { file_path: path, file_name: `${label}.pdf`, file_type: "application/pdf", file_size_bytes: bytes.length, file_hash: hash } });
  return r.body as { id: string; row_version: number };
}

beforeAll(async () => {
  org = await fx.org("p24");
  lead = await fx.user("p24-lead", { orgId: org, role: "TMF Lead" });
  cra = await fx.user("p24-cra", { orgId: org, role: "CRA" });
  superUser = await fx.user("p24-super", { orgId: org, role: "Super User" });
  trialAdmin = await fx.user("p24-tadmin", { orgId: org, role: "Trial Administrator" });
  outsider = await fx.user("p24-out", { orgId: await fx.org("p24-b"), role: "System Administrator" });
  study = await fx.study(org, "P24");
  other = await fx.study(org, "P24O");
  await fx.member(org, study.code, cra, "CRA");
  await fx.member(org, study.code, trialAdmin, "Trial Administrator");
  const { error } = await lead.db.rpc("seed_study_tmf_config", { p_study_code: study.code });
  if (error) throw error;
  const { data } = await admin().from("tmf_config").select("artifact_num").eq("study_id", study.code).eq("type", "artifact").eq("is_enabled", true).order("artifact_num").limit(1).single();
  artifact = data!.artifact_num;
  const { data: mt } = await admin().from("milestone_types").select("code").limit(1).single();
  const ms = await admin().from("milestones").insert([
    { org_id: org, study_id: study.id, scope_type: "study", scope_id: study.id, milestone_type: mt!.code, planned_date: "2026-12-01" },
    { org_id: org, study_id: other.id, scope_type: "study", scope_id: other.id, milestone_type: mt!.code, planned_date: "2026-12-01" },
  ]).select("id, study_id");
  if (ms.error) throw ms.error;
  milestone = ms.data!.find((m) => m.study_id === study.id)!.id;
  otherMilestone = ms.data!.find((m) => m.study_id === other.id)!.id;
  item = await storeAndReceive("ethics");
});

afterAll(async () => {
  const a = admin();
  await a.from("intake_items").delete().eq("org_id", org);
  await a.from("document_tasks").delete().eq("org_id", org);
  await a.from("document_file_versions").delete().eq("org_id", org);
  await a.from("documents").delete().eq("org_id", org);
  await a.from("export_jobs").delete().eq("org_id", org);
  await a.from("artifact_field_rules").delete().eq("org_id", org);
  await a.from("org_security_settings").delete().eq("org_id", org);
  await a.from("milestones").delete().eq("org_id", org);
  if (paths.length) await a.storage.from("Documents").remove(paths);
  await fx.cleanup();
});

describe("indexing fields and timeline (IDX-04, IDX-07)", () => {
  it("comments take up to 64,000 characters", async () => {
    const long = await call(intakeItem.PATCH, { token: cra.token, method: "PATCH", params: { studyId: study.id, itemId: item.id }, body: { row_version: item.row_version, notes: "x".repeat(64001) } });
    expect(long.status).toBe(400);
    const ok = await call(intakeItem.PATCH, { token: cra.token, method: "PATCH", params: { studyId: study.id, itemId: item.id }, body: { row_version: item.row_version, notes: "x".repeat(64000) } });
    expect(ok.status).toBe(200);
    item = ok.body;
  });

  it("the milestone must be one of the study's", async () => {
    const r = await call(intakeItem.PATCH, { token: cra.token, method: "PATCH", params: { studyId: study.id, itemId: item.id }, body: { row_version: item.row_version, milestone_id: otherMilestone } });
    expect(r.status).toBe(400);
    expect(r.body.error.message).toMatch(/milestone of this study/);
  });

  it("expiry date can be required at intake, and every new field is filed onto the document", async () => {
    expect((await call(rules.PUT, { token: lead.token, method: "PUT", body: { artifact_num: artifact, required_fields: ["expiry_date"], custom_fields: [], change_reason: "Expiry tracked" } })).status).toBe(201);
    const saved = await call(intakeItem.PATCH, { token: cra.token, method: "PATCH", params: { studyId: study.id, itemId: item.id },
      body: { row_version: item.row_version, artifact_num: artifact, author: "Dr Ada Lee", received_date: "2026-10-01", received_as_certified_copy: true, milestone_id: milestone } });
    expect(saved.status).toBe(200);
    item = saved.body;
    const blocked = await call(fileItem.POST, { token: cra.token, method: "POST", params: { studyId: study.id, itemId: item.id } });
    expect(blocked.status).toBe(400);
    expect(blocked.body.error.message).toMatch(/Expiry date/);
    const withExpiry = await call(intakeItem.PATCH, { token: cra.token, method: "PATCH", params: { studyId: study.id, itemId: item.id }, body: { row_version: item.row_version, expiry_date: "2028-01-31" } });
    item = withExpiry.body;
    const filed = await call(fileItem.POST, { token: cra.token, method: "POST", params: { studyId: study.id, itemId: item.id } });
    expect(filed.status).toBe(201);
    docId = filed.body.document_id;
    const { data: doc } = await admin().from("documents").select("author, received_date, received_as_certified_copy, milestone_id, expiry_date, comments").eq("org_id", org).single();
    expect(doc).toMatchObject({ author: "Dr Ada Lee", received_date: "2026-10-01", received_as_certified_copy: true, milestone_id: milestone, expiry_date: "2028-01-31" });
    expect(doc!.comments).toHaveLength(64000);
    const detail = await call(docRoute.GET, { token: cra.token, params: { documentId: docId } });
    expect(detail.body).toMatchObject({ author: "Dr Ada Lee", received_as_certified_copy: true });
  });

  it("changes to the new fields are snapshotted", async () => {
    const { data: d } = await admin().from("documents").select("id").eq("org_id", org).single();
    docId = d!.id;
    const { error } = await cra.db.from("documents").update({ author: "Dr A. Lee" }).eq("id", docId);
    expect(error).toBeNull();
    const { data } = await admin().from("document_metadata_versions").select("snapshot").eq("document_id", docId).order("version_no", { ascending: false }).limit(1).single();
    expect(data!.snapshot).toMatchObject({ author: "Dr Ada Lee", received_as_certified_copy: true });
  });
});

describe("preview link (IDX-01)", () => {
  it("study members get a short link; others don't", async () => {
    const next = await storeAndReceive("preview");
    const r = await call(preview.POST, { token: cra.token, method: "POST", params: { studyId: study.id, itemId: next.id } });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ expires_in: 60, file_name: "preview.pdf" });
    expect((await (await fetch(r.body.url)).text())).toContain("part24 preview");
    expect((await call(preview.POST, { token: outsider.token, method: "POST", params: { studyId: study.id, itemId: next.id } })).status).toBe(404);
  });
});

describe("idle sign-out setting (PLT-06)", () => {
  it("administrators set it with a reason; everyone reads it", async () => {
    expect((await call(security.PUT, { token: cra.token, method: "PUT", body: { require_mfa: false, sso_domain: null, idle_timeout_minutes: 30, reason: "Security policy" } })).status).toBe(403);
    const admins = await fx.user("p24-admin", { orgId: org, role: "System Administrator" });
    expect((await call(security.PUT, { token: admins.token, method: "PUT", body: { require_mfa: false, sso_domain: null, idle_timeout_minutes: 3, reason: "Security policy" } })).status).toBe(400);
    expect((await call(security.PUT, { token: admins.token, method: "PUT", body: { require_mfa: false, sso_domain: null, idle_timeout_minutes: 30, reason: "Security policy" } })).status).toBe(200);
    expect((await call(security.GET, { token: cra.token })).body.idle_timeout_minutes).toBe(30);
    // Saving the policy without the field keeps the timeout.
    await call(security.PUT, { token: admins.token, method: "PUT", body: { require_mfa: false, sso_domain: null, reason: "SSO unchanged" } });
    expect((await call(security.GET, { token: cra.token })).body.idle_timeout_minutes).toBe(30);
  });
});

describe("scheduled integrity re-check (DI-07)", () => {
  it("a stored file that no longer matches its hash is flagged and audited", async () => {
    const good = new TextEncoder().encode(`%PDF-1.4 original ${fx.runId}`);
    const hash = sha(good);
    const path = `${org}/${study.code}/${hash}.pdf`;
    await admin().storage.from("Documents").upload(path, new TextEncoder().encode(`%PDF-1.4 tampered ${fx.runId}`), { upsert: true });
    paths.push(path);
    const { data: doc } = await admin().from("documents").insert([{ org_id: org, user_id: lead.id, study_id: study.code, artifact_num: artifact, artifact_name: "x",
      status: "Draft", file_path: path, file_name: "t.pdf", file_type: "application/pdf", file_hash: hash }]).select("id").single();
    const r = await recheckFiles(10, [doc!.id, docId]);
    expect(r).toEqual({ checked: 2, failed: 1 });
    const { data: v } = await admin().from("document_file_versions").select("verification_status").eq("document_id", doc!.id).single();
    expect(v!.verification_status).toBe("mismatch");
    const { data: audit } = await admin().from("audit_trail").select("action, new_value, user_email").eq("document_id", doc!.id).eq("action", "File integrity check failed");
    expect(audit).toEqual([expect.objectContaining({ user_email: "system", new_value: expect.stringMatching(/mismatch \(scheduled check\)/) })]);
  });
});

describe("Super User and Trial Administrator (USR-02, USR-03)", () => {
  it("a Super User sees every study but changes nothing", async () => {
    for (const s of [study, other]) expect((await superUser.db.rpc("can_access_study_id", { p_study_id: s.id })).data).toBe(true);
    const { data: docs } = await superUser.db.from("documents").select("id").eq("org_id", org);
    expect(docs!.length).toBeGreaterThan(0);
    expect((await call(intake.POST, { token: superUser.token, method: "POST", params: { studyId: study.id }, body: { file_path: `${org}/${study.code}/${"e".repeat(64)}.pdf`, file_name: "x.pdf", file_hash: "e".repeat(64) } })).status).toBe(403);
    const upd = await superUser.db.from("documents").update({ owner: "me" }).eq("id", docId).select();
    expect(upd.error !== null || upd.data?.length === 0).toBe(true);
    const { data: audit } = await superUser.db.from("audit_trail").select("id").eq("org_id", org).limit(1);
    expect(audit!.length).toBe(1);
  });

  it("a Trial Administrator runs their own studies only, without organisation-wide rights", async () => {
    expect((await trialAdmin.db.rpc("can_access_study_id", { p_study_id: study.id })).data).toBe(true);
    expect((await trialAdmin.db.rpc("can_access_study_id", { p_study_id: other.id })).data).toBe(false);
    const perm = async (p: string) => (await trialAdmin.db.rpc("has_org_permission", { p_org_id: org, p_permission: p })).data;
    expect(await perm("edit_study")).toBe(true);
    // Part 27 (USR-03): documents are read-only for a Trial Administrator; they delete and decide deletion requests.
    expect(await perm("upload_document")).toBe(false);
    expect(await perm("delete_document")).toBe(true);
    expect(await perm("invite_users")).toBe(false);
    expect(await perm("approve_document")).toBe(false);
  });
});

describe("activity feed (PLT-04)", () => {
  it("lists the caller's own background jobs only", async () => {
    const { error } = await admin().from("export_jobs").insert([{ org_id: org, study_id: study.id, kind: "zip", status: "done", requested_by: lead.id, file_count: 3 }]);
    expect(error).toBeNull();
    const mine = await call(activity.GET, { token: lead.token });
    expect(mine.body.data).toEqual([expect.objectContaining({ type: "export", label: "ZIP export", status: "done", study: study.code, detail: "3 file(s)" })]);
    expect((await call(activity.GET, { token: cra.token })).body.data).toEqual([]);
  });
});
