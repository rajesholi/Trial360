// Part 29: saved Navigator views (NAV-09), export column order (NAV-05), risk in the document metadata (RSK-04), the
// AI summary with QC flags (VWR-04), intake alias at study creation (STU-01), and the authorization gaps: links never
// show or count hidden records (AZB-05) and notifications stay with their reader (AZB-03).
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as savedViews from "@/app/api/v1/studies/[studyId]/saved-views/route";
import * as savedView from "@/app/api/v1/saved-views/[viewId]/route";
import * as removeView from "@/app/api/v1/saved-views/[viewId]/remove/route";
import * as exportNav from "@/app/api/v1/studies/[studyId]/navigator/export/route";
import * as docRisk from "@/app/api/v1/documents/[documentId]/risk/route";
import * as summary from "@/app/api/v1/documents/[documentId]/summary/route";
import * as links from "@/app/api/v1/documents/[documentId]/links/route";
import * as intakeEmail from "@/app/api/v1/studies/[studyId]/intake-email/route";
import * as notices from "@/app/api/v1/me/notifications/route";
import { notify } from "@/lib/api/notify";
import { Fixtures, admin, apiRequest, call, type TestUser } from "./fixtures";

const fx = new Fixtures();
let org: string;
let lead: TestUser, cra: TestUser, siteCra: TestUser, auditor: TestUser;
let study: { id: string; code: string };
let s1: string, s2: string;
let artifact: string;
let docA: string, docB: string;
const paths: string[] = [];
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

async function seedDoc(title: string, scope: { country?: string; site?: string } = {}) {
  const bytes = new TextEncoder().encode(`%PDF-1.4 part29 ${title} ${fx.runId}`);
  const hash = sha(bytes);
  const path = `${org}/${study.code}/${hash}.pdf`;
  await admin().storage.from("Documents").upload(path, bytes, { upsert: true });
  paths.push(path);
  const { data, error } = await admin().from("documents").insert([{ org_id: org, user_id: lead.id, study_id: study.code, artifact_num: artifact, artifact_name: "Doc",
    status: "Approved", approved_at: new Date().toISOString(), approved_by: "seed@example.test", custom_file_name: title, file_path: path, file_name: `${title}.pdf`,
    file_type: "application/pdf", file_hash: hash, study_country_id: scope.country ?? null, study_site_id: scope.site ?? null }]).select("id").single();
  if (error) throw error;
  return data.id as string;
}

beforeAll(async () => {
  org = await fx.org("p29");
  lead = await fx.user("p29-lead", { orgId: org, role: "TMF Lead" });
  cra = await fx.user("p29-cra", { orgId: org, role: "CRA" });
  siteCra = await fx.user("p29-sitecra", { orgId: org, role: "CRA" });
  auditor = await fx.user("p29-aud", { orgId: org, role: "Auditor" });
  study = await fx.study(org, "P29");
  for (const u of [cra, siteCra]) await fx.member(org, study.code, u, "CRA");
  await fx.member(org, study.code, auditor, "Auditor");
  const a = admin();
  const { error } = await lead.db.rpc("seed_study_tmf_config", { p_study_code: study.code });
  if (error) throw error;
  artifact = (await a.from("tmf_config").select("artifact_num").eq("study_id", study.code).eq("type", "artifact").eq("is_enabled", true).order("artifact_num").limit(1).single()).data!.artifact_num;
  const party = (await a.from("parties").insert([{ org_id: org, party_type: "site", name: `Site ${fx.runId}` }]).select("id").single()).data!.id;
  const de = (await a.from("study_countries").insert([{ org_id: org, study_id: study.id, country_code: "DE" }]).select("id").single()).data!.id;
  s1 = (await a.from("study_sites").insert([{ org_id: org, study_id: study.id, study_country_id: de, site_number: "101", site_party_id: party, display_name: "Site 101", status: "ongoing" }]).select("id").single()).data!.id;
  s2 = (await a.from("study_sites").insert([{ org_id: org, study_id: study.id, study_country_id: de, site_number: "102", site_party_id: party, display_name: "Site 102", status: "ongoing" }]).select("id").single()).data!.id;
  await a.from("study_members").update({ site_ids: [s1] }).eq("study_id", study.code).eq("user_id", siteCra.id);
  docA = await seedDoc("Study plan");
  docB = await seedDoc("Site 102 log", { country: de, site: s2 });
  const { error: lErr } = await a.from("document_links").insert([{ org_id: org, study_id: study.id, from_document_id: docA, to_document_id: docB, link_type: "relates_to" }]);
  if (lErr) throw lErr;
});

afterAll(async () => {
  const a = admin();
  await a.from("navigator_saved_views").delete().eq("org_id", org);
  await a.from("user_notifications").delete().eq("org_id", org);
  await a.from("ai_recommendations").delete().eq("org_id", org);
  await a.from("ai_settings").delete().eq("org_id", org);
  await a.from("document_links").delete().eq("org_id", org);
  await a.from("study_intake_addresses").delete().eq("org_id", org);
  await a.from("document_file_versions").delete().eq("org_id", org);
  await a.from("documents").delete().eq("org_id", org);
  if (paths.length) await a.storage.from("Documents").remove(paths);
  await fx.cleanup();
});

describe("saved Navigator views (NAV-09)", () => {
  const view = { chips: [{ field: "zone", value: "01", label: "01 Trial Management" }], status: "Final", level: "Study", historical: false, search: "plan",
    inside: false, rules: [{ column: "owner", op: "contains", value: "Smith" }], sort: { column: "title", dir: "asc" }, columns: ["title", "nav_status", "owner"], density: "compact" };
  let id: string;

  it("a user saves, lists, updates and removes their own views; names are unique per user and study", async () => {
    const r = await call(savedViews.POST, { token: cra.token, method: "POST", params: { studyId: study.id }, body: { name: "My finals", view } });
    expect(r.status).toBe(201);
    id = r.body.id;
    expect((await call(savedViews.POST, { token: cra.token, method: "POST", params: { studyId: study.id }, body: { name: "my finals ", view } })).status).toBe(400);
    expect((await call(savedViews.POST, { token: lead.token, method: "POST", params: { studyId: study.id }, body: { name: "My finals", view } })).status).toBe(201);
    const list = await call(savedViews.GET, { token: cra.token, params: { studyId: study.id } });
    expect(list.body.data).toEqual([expect.objectContaining({ id, name: "My finals", view })]);
    const up = await call(savedView.PATCH, { token: cra.token, method: "PATCH", params: { viewId: id }, body: { view: { ...view, density: "comfortable" } } });
    expect(up.body.view.density).toBe("comfortable");
    expect((await call(savedViews.POST, { token: cra.token, method: "POST", params: { studyId: study.id }, body: { name: "Bad", view: { ...view, extra: 1 } } })).status).toBe(400);
  });

  it("nobody else can read, change or remove them; removal is soft and stamped by the database", async () => {
    expect((await call(savedView.PATCH, { token: lead.token, method: "PATCH", params: { viewId: id }, body: { name: "Taken" } })).status).toBe(404);
    expect((await call(removeView.POST, { token: lead.token, method: "POST", params: { viewId: id } })).status).toBe(404);
    const { data: seen } = await lead.db.from("navigator_saved_views").select("id").eq("id", id);
    expect(seen).toEqual([]);
    const { error } = await cra.db.from("navigator_saved_views").update({ user_id: lead.id }).eq("id", id);
    expect(error).not.toBeNull();
    expect((await call(removeView.POST, { token: cra.token, method: "POST", params: { viewId: id } })).status).toBe(200);
    expect((await call(savedViews.GET, { token: cra.token, params: { studyId: study.id } })).body.data).toEqual([]);
    const { data: row } = await admin().from("navigator_saved_views").select("removed_at").eq("id", id).single();
    expect(Math.abs(Date.parse(row!.removed_at) - Date.now())).toBeLessThan(5 * 60000);
    expect((await call(removeView.POST, { token: cra.token, method: "POST", params: { viewId: id } })).status).toBe(404);
  });
});

describe("export follows the column order (NAV-05)", () => {
  it("CSV headers come in the order the user chose; without columns every column is exported", async () => {
    const csvHead = async (body: unknown) => {
      const res = await exportNav.POST(apiRequest("/api/v1/test", { method: "POST", token: lead.token, body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }),
        { params: Promise.resolve({ studyId: study.id }) });
      expect(res.status).toBe(200);
      const text = await res.text();
      return text.replace(/^﻿/, "").split(/\r?\n/)[0];
    };
    expect(await csvHead({ format: "csv", columns: ["owner", "title", "nav_status", "link_count"] })).toBe("Owner,Title,Status,Links");
    expect((await csvHead({ format: "csv" })).split(",")).toHaveLength(16);
  });
});

describe("links never show or count hidden records (AZB-05)", () => {
  it("a site-limited user sees no link to the other site's record, and the Links count leaves it out", async () => {
    const full = await call(links.GET, { token: lead.token, params: { documentId: docA } });
    expect(full.body.data).toHaveLength(1);
    const limited = await call(links.GET, { token: siteCra.token, params: { documentId: docA } });
    expect(limited.status).toBe(200);
    expect(limited.body.data).toEqual([]);
    const { data: leadRow } = await lead.db.from("navigator_items").select("link_count").eq("document_id", docA).single();
    const { data: siteRow } = await siteCra.db.from("navigator_items").select("link_count").eq("document_id", docA).single();
    expect(leadRow!.link_count).toBe(1);
    expect(siteRow!.link_count).toBe(0);
    const { data: raw } = await siteCra.db.from("document_links").select("id").eq("from_document_id", docA);
    expect(raw).toEqual([]);
  });
});

describe("notifications stay with their reader (AZB-03)", () => {
  it("a user lists only their own notices and cannot write or read anyone else's", async () => {
    await notify([{ org_id: org, user_id: lead.id, kind: "export_ready", title: `Secret export ${fx.runId}`, body: "Site 102 log", panel: "reports" }]);
    const mine = await call(notices.GET, { token: lead.token });
    expect(JSON.stringify(mine.body)).toContain(`Secret export ${fx.runId}`);
    const theirs = await call(notices.GET, { token: siteCra.token });
    expect(JSON.stringify(theirs.body)).not.toContain("Secret export");
    const { data } = await siteCra.db.from("user_notifications").select("id").eq("user_id", lead.id);
    expect(data).toEqual([]);
    const { error } = await siteCra.db.from("user_notifications").insert([{ org_id: org, user_id: siteCra.id, kind: "export_ready", title: "Forged" }]);
    expect(error).not.toBeNull();
  });
});

describe("risk impact and score in the metadata (RSK-04)", () => {
  it("shows the artifact's impact and current score at its location, for roles that see risk", async () => {
    const r = await call(docRisk.GET, { token: lead.token, params: { documentId: docA } });
    expect(r.status).toBe(200);
    expect([1, 2, 3]).toContain(r.body.impact);
    expect(typeof r.body.score).toBe("number");
    expect(typeof r.body.explanation).toBe("string");
    expect((await call(docRisk.GET, { token: siteCra.token, params: { documentId: docB } })).status).toBe(404);
  });
});

describe("AI summary with QC flags and metadata (VWR-04)", () => {
  it("the summary comes with the pre-QC flags for the file and the record it summarises", async () => {
    const a = admin();
    await a.from("ai_settings").insert([{ org_id: org, feature: "summary", enabled: true, change_reason: "test" }]);
    const { data: d } = await a.from("documents").select("file_hash").eq("id", docA).single();
    const base = { org_id: org, study_id: study.id, document_id: docA, file_hash: d!.file_hash, model: "claude-test", model_version: "1", requested_by: lead.id };
    const { error } = await a.from("ai_recommendations").insert([
      { ...base, feature: "summary", prompt_version: "summary-v1", output: { summary: "A plan.", key_points: [{ point: "Scope", page: 2 }] } },
      { ...base, feature: "pre_qc_checks", prompt_version: "preqc-v1", output: { flags: [{ check: "unsigned", severity: "high", detail: "Signature block empty", pages: [3] }] } },
    ]);
    if (error) throw error;
    const r = await call(summary.POST, { token: cra.token, method: "POST", params: { documentId: docA } });
    expect(r.status).toBe(200);
    expect(r.body.output.summary).toBe("A plan.");
    expect(r.body.qc_flags).toMatchObject({ flags: [expect.objectContaining({ detail: "Signature block empty", pages: [3] })], same_file: true });
    expect(r.body.metadata).toMatchObject({ status: "Final", artifact: expect.stringContaining(artifact) });
  });
});

describe("intake email alias when the study is created (STU-01)", () => {
  it("is set through the intake-email route with its uniqueness check and reason", async () => {
    const alias = `p29-${fx.runId}`.toLowerCase().slice(0, 40);
    const r = await call(intakeEmail.POST, { token: lead.token, method: "POST", params: { studyId: study.id }, body: { action: "set_address", alias, enabled: true, reason: "Set when the study was created" } });
    expect(r.status).toBe(200);
    const { data } = await admin().from("study_intake_addresses").select("alias, enabled").eq("study_id", study.id).single();
    expect(data).toEqual({ alias, enabled: true });
  });
});
