// Part 25: site-level access within a study (USR-06). A member limited to site S1 (country DE) sees S1, DE and
// study-level records only, and files only at S1. Unrestricted roles, rows and grants are not affected.
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as members from "@/app/api/v1/studies/[studyId]/members/route";
import * as member from "@/app/api/v1/study-members/[memberId]/route";
import * as intake from "@/app/api/v1/studies/[studyId]/intake/route";
import * as intakeItem from "@/app/api/v1/studies/[studyId]/intake/[itemId]/route";
import * as fileItem from "@/app/api/v1/studies/[studyId]/intake/[itemId]/file/route";
import { Fixtures, admin, call, type TestUser } from "./fixtures";

const fx = new Fixtures();
let org: string;
let lead: TestUser, cra: TestUser, cra2: TestUser;
let study: { id: string; code: string }, other: { id: string; code: string };
let de: string, fr: string, s1: string, s2: string, s3: string, otherSite: string;
let artifact: string;
const doc: Record<string, string> = {};
const paths: string[] = [];
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

async function seedDoc(key: string, country: string | null, site: string | null) {
  const bytes = new TextEncoder().encode(`%PDF-1.4 ${key} ${fx.runId}`);
  const hash = sha(bytes);
  const path = `${org}/${study.code}/${hash}.pdf`;
  await admin().storage.from("Documents").upload(path, bytes, { upsert: true });
  paths.push(path);
  const { data, error } = await admin().from("documents").insert([{ org_id: org, user_id: lead.id, study_id: study.code, artifact_num: artifact, artifact_name: key,
    status: "Draft", file_path: path, file_name: `${key}.pdf`, file_type: "application/pdf", file_hash: hash, study_country_id: country, study_site_id: site }]).select("id").single();
  if (error) throw error;
  doc[key] = data.id;
}
const memberId = async (u: TestUser) => (await admin().from("study_members").select("id").eq("study_id", study.code).eq("user_id", u.id).single()).data!.id as string;
const visible = async (u: TestUser) => new Set(((await u.db.from("documents").select("id").eq("org_id", org)).data ?? []).map((d) => d.id));

beforeAll(async () => {
  org = await fx.org("p25");
  lead = await fx.user("p25-lead", { orgId: org, role: "TMF Lead" });
  cra = await fx.user("p25-cra", { orgId: org, role: "CRA" });
  cra2 = await fx.user("p25-cra2", { orgId: org, role: "CRA" });
  study = await fx.study(org, "P25");
  other = await fx.study(org, "P25O");
  await fx.member(org, study.code, cra, "CRA");
  await fx.member(org, study.code, cra2, "CRA");
  const a = admin();
  const { error } = await lead.db.rpc("seed_study_tmf_config", { p_study_code: study.code });
  if (error) throw error;
  artifact = (await a.from("tmf_config").select("artifact_num").eq("study_id", study.code).eq("type", "artifact").eq("is_enabled", true).order("artifact_num").limit(1).single()).data!.artifact_num;
  const party = (await a.from("parties").insert([{ org_id: org, party_type: "site", name: `Site ${fx.runId}` }]).select("id").single()).data!.id;
  de = (await a.from("study_countries").insert([{ org_id: org, study_id: study.id, country_code: "DE" }]).select("id").single()).data!.id;
  fr = (await a.from("study_countries").insert([{ org_id: org, study_id: study.id, country_code: "FR" }]).select("id").single()).data!.id;
  const site = async (st: string, country: string, n: string) =>
    (await a.from("study_sites").insert([{ org_id: org, study_id: st, study_country_id: country, site_number: n, site_party_id: party, display_name: `Site ${n}`, status: "ongoing" }]).select("id").single()).data!.id as string;
  s1 = await site(study.id, de, "101");
  s2 = await site(study.id, de, "102");
  s3 = await site(study.id, fr, "201");
  const otherDe = (await a.from("study_countries").insert([{ org_id: org, study_id: other.id, country_code: "DE" }]).select("id").single()).data!.id;
  otherSite = await site(other.id, otherDe, "901");
  await seedDoc("study", null, null);
  await seedDoc("de", de, null);
  await seedDoc("fr", fr, null);
  await seedDoc("s1", de, s1);
  await seedDoc("s2", de, s2);
  await seedDoc("s3", fr, s3);
  await a.from("placeholders").insert([
    { org_id: org, study_id: study.id, artifact_num: artifact, level: "site", study_site_id: s1, study_country_id: de, title: "Expected at 101" },
    { org_id: org, study_id: study.id, artifact_num: artifact, level: "site", study_site_id: s2, study_country_id: de, title: "Expected at 102" },
  ]);
});

afterAll(async () => {
  const a = admin();
  await a.from("study_access_grants").delete().eq("org_id", org);
  await a.from("placeholders").delete().eq("org_id", org);
  await a.from("intake_items").delete().eq("org_id", org);
  await a.from("document_file_versions").delete().eq("org_id", org);
  await a.from("documents").delete().eq("org_id", org);
  if (paths.length) await a.storage.from("Documents").remove(paths);
  await fx.cleanup();
});

describe("setting site access", () => {
  it("only administrators and TMF leads limit a member, to sites of the study, with a reason", async () => {
    const id = await memberId(cra);
    expect((await call(member.PATCH, { token: cra2.token, method: "PATCH", params: { memberId: id }, body: { action: "set_sites", site_ids: [s1], reason: "Monitor for 101" } })).status).toBe(403);
    const wrong = await call(member.PATCH, { token: lead.token, method: "PATCH", params: { memberId: id }, body: { action: "set_sites", site_ids: [otherSite], reason: "Monitor for 101" } });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.message).toMatch(/sites of this study/);
    const ok = await call(member.PATCH, { token: lead.token, method: "PATCH", params: { memberId: id }, body: { action: "set_sites", site_ids: [s1], reason: "Monitor for 101" } });
    expect(ok.status).toBe(200);
    expect(ok.body.site_ids).toEqual([s1]);
    const { data: audit } = await admin().from("audit_trail").select("new_value, signature_reason").eq("org_id", org).eq("action", "Study site access changed");
    expect(audit).toEqual([expect.objectContaining({ new_value: `${cra.email}: site(s) 101`, signature_reason: "Monitor for 101" })]);
    const list = await call(members.GET, { token: lead.token, params: { studyId: study.id } });
    expect(list.body.data.find((m: { email: string }) => m.email === cra.email).site_ids).toEqual([s1]);
  });
});

describe("what a site-restricted member sees", () => {
  it("their site, their site's country and study level; nothing else", async () => {
    const v = await visible(cra);
    expect([...v].sort()).toEqual([doc.study, doc.de, doc.s1].sort());
    expect((await visible(cra2)).size).toBe(6);
    expect((await visible(lead)).size).toBe(6);
  });

  it("the Navigator counts only what they can see", async () => {
    const { data } = await cra.db.from("navigator_items").select("title").eq("org_id", org).eq("study_code", study.code).eq("kind", "document");
    expect((data ?? []).map((r) => r.title).sort()).toEqual(["de.pdf", "s1.pdf", "study.pdf"]);
    // Placeholders follow the same rule (these two were fulfilled at once by the matching documents).
    const { data: ph } = await cra.db.from("placeholders").select("title").eq("org_id", org);
    expect((ph ?? []).map((p) => p.title)).toEqual(["Expected at 101"]);
    expect(((await cra2.db.from("placeholders").select("title").eq("org_id", org)).data ?? []).length).toBe(2);
  });

  it("file versions and stored files follow the document", async () => {
    const { data: versions } = await cra.db.from("document_file_versions").select("document_id").eq("org_id", org);
    expect(new Set((versions ?? []).map((x) => x.document_id))).toEqual(new Set([doc.study, doc.de, doc.s1]));
    const { data: own } = await admin().from("documents").select("file_path").eq("id", doc.s1).single();
    const { data: theirs } = await admin().from("documents").select("file_path").eq("id", doc.s2).single();
    expect((await cra.db.storage.from("Documents").createSignedUrl(own!.file_path, 60)).error).toBeNull();
    expect((await cra.db.storage.from("Documents").createSignedUrl(theirs!.file_path, 60)).error).not.toBeNull();
  });

  it("text search does not reveal other sites' documents", async () => {
    const { data, error } = await cra.db.rpc("search_document_text", { p_study: study.id, p_query: "s2", p_limit: 10 });
    expect(error).toBeNull();
    expect((data ?? []).map((h: { document_id: string }) => h.document_id)).not.toContain(doc.s2);
    expect((await cra.db.from("findings").select("id").eq("org_id", org)).error).toBeNull();
  });
});

describe("what a site-restricted member can file", () => {
  async function receive(label: string) {
    const bytes = new TextEncoder().encode(`%PDF-1.4 intake ${label} ${fx.runId}`);
    const hash = sha(bytes);
    const path = `${org}/${study.code}/${hash}.pdf`;
    await cra.db.storage.from("Documents").upload(path, bytes);
    paths.push(path);
    const r = await call(intake.POST, { token: cra.token, method: "POST", params: { studyId: study.id }, body: { file_path: path, file_name: `${label}.pdf`, file_type: "application/pdf", file_size_bytes: bytes.length, file_hash: hash } });
    expect(r.status).toBe(201);
    return r.body as { id: string; row_version: number };
  }

  it("intake items can't be moved to another site; filing works only at their site", async () => {
    let item = await receive("visit");
    const away = await call(intakeItem.PATCH, { token: cra.token, method: "PATCH", params: { studyId: study.id, itemId: item.id }, body: { row_version: item.row_version, artifact_num: artifact, study_country_id: de, study_site_id: s2 } });
    expect(away.status).toBeGreaterThanOrEqual(400);
    const studyLevel = await call(intakeItem.PATCH, { token: cra.token, method: "PATCH", params: { studyId: study.id, itemId: item.id }, body: { row_version: item.row_version, artifact_num: artifact } });
    expect(studyLevel.status).toBe(200);
    item = studyLevel.body;
    const blocked = await call(fileItem.POST, { token: cra.token, method: "POST", params: { studyId: study.id, itemId: item.id } });
    expect(blocked.status).toBe(404);
    const home = await call(intakeItem.PATCH, { token: cra.token, method: "PATCH", params: { studyId: study.id, itemId: item.id }, body: { row_version: item.row_version, study_country_id: de, study_site_id: s1 } });
    expect(home.status).toBe(200);
    const filed = await call(fileItem.POST, { token: cra.token, method: "POST", params: { studyId: study.id, itemId: item.id } });
    expect(filed.status).toBe(201);
    const { data: d } = await admin().from("documents").select("study_site_id").eq("id", filed.body.document_id).single();
    expect(d!.study_site_id).toBe(s1);
  });

  it("their documents can't be moved to another site or level", async () => {
    const away = await cra.db.from("documents").update({ study_site_id: s2 }).eq("id", doc.s1).select();
    expect(away.error?.message ?? "").toMatch(/limited to certain sites/);
    const up = await cra.db.from("documents").update({ study_site_id: null, study_country_id: null }).eq("id", doc.s1).select();
    expect(up.error?.message ?? "").toMatch(/limited to certain sites/);
    // Other changes to visible documents are unaffected.
    const owner = await cra.db.from("documents").update({ owner: "CRA 101" }).eq("id", doc.s1).select("owner").single();
    expect(owner.data?.owner).toBe("CRA 101");
  });
});

describe("what lifts the restriction", () => {
  it("a whole-study access grant", async () => {
    const { error } = await admin().from("study_access_grants").insert([{ org_id: org, study_id: study.code, user_id: cra.id, is_active: true }]);
    expect(error).toBeNull();
    expect((await visible(cra)).size).toBeGreaterThanOrEqual(6);
    await admin().from("study_access_grants").delete().eq("user_id", cra.id);
    expect((await visible(cra)).has(doc.s2)).toBe(false);
  });

  it("clearing the sites gives the whole study back", async () => {
    const r = await call(member.PATCH, { token: lead.token, method: "PATCH", params: { memberId: await memberId(cra) }, body: { action: "set_sites", site_ids: [], reason: "Back to the whole study" } });
    expect(r.status).toBe(200);
    expect(r.body.site_ids).toBeNull();
    expect((await visible(cra)).has(doc.s3)).toBe(true);
  });
});
