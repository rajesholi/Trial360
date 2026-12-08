// Part 41a (RM-01 phase 1): a document's record type comes from the taxonomy version its study is pinned to, not the
// globally active one; studies on the active version behave as before.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, type TestUser } from "./fixtures";

const fx = new Fixtures();
let org: string;
let lead: TestUser;
let pinned: { id: string; code: string }, current: { id: string; code: string };
let testVersion: string, activeVersion: string;
let testArtifact: string;
const docs: string[] = [];

async function file(studyCode: string, num: string) {
  const { data, error } = await admin().from("documents").insert([{ org_id: org, user_id: lead.id, study_id: studyCode, status: "Draft",
    artifact_num: num, artifact_name: "Trial Master File Plan" }]).select("id, taxonomy_artifact_id").single();
  if (error) throw error;
  docs.push(data.id);
  return data.taxonomy_artifact_id as string | null;
}

beforeAll(async () => {
  const a = admin();
  org = await fx.org("p41");
  lead = await fx.user("p41-lead", { orgId: org, role: "TMF Lead" });
  pinned = await fx.study(org, "pinned");
  current = await fx.study(org, "current");
  activeVersion = (await a.from("studies").select("taxonomy_version_id").eq("id", current.id).single()).data!.taxonomy_version_id;
  const { data: v, error } = await a.from("taxonomy_versions").insert([{ model: "TMF RM TEST", version: `P41-${fx.runId}`, status: "retired", notes: "part41 test" }]).select("id").single();
  if (error) throw error;
  testVersion = v.id;
  await a.from("taxonomy_zones").insert([{ version_id: testVersion, zone_num: "01", name: "Trial Management (test)" }]);
  await a.from("taxonomy_sections").insert([{ version_id: testVersion, section_num: "01.01", zone_num: "01", name: "Trial Oversight (test)" }]);
  const { data: art, error: aErr } = await a.from("taxonomy_artifacts").insert([{ version_id: testVersion, unique_id: "941", artifact_num: "01.01.01", zone_num: "01",
    section_num: "01.01", name: "Plan (test version)", classification: "Core", definition: "test", sponsor_doc: true, investigator_doc: false,
    device_sponsor_doc: false, device_investigator_doc: false, iis_requirement: "M", sort_order: 1 }]).select("id").single();
  if (aErr) throw aErr;
  testArtifact = art.id;
  // The service role may re-pin a study (the signed migration is the user path).
  const { error: pErr } = await a.from("studies").update({ taxonomy_version_id: testVersion }).eq("id", pinned.id);
  if (pErr) throw pErr;
});

afterAll(async () => {
  const a = admin();
  if (docs.length) await a.from("documents").delete().in("id", docs);
  await a.from("studies").update({ taxonomy_version_id: activeVersion }).eq("id", pinned.id);
  await fx.cleanup();
  await a.from("taxonomy_artifacts").delete().eq("version_id", testVersion);
  await a.from("taxonomy_sections").delete().eq("version_id", testVersion);
  await a.from("taxonomy_zones").delete().eq("version_id", testVersion);
  await a.from("taxonomy_versions").delete().eq("id", testVersion);
});

describe("record type resolution (RM-01 phase 1)", () => {
  it("a study pinned to another version links new documents to that version's record type", async () => {
    expect(await file(pinned.code, "01.01.01")).toBe(testArtifact);
  });

  it("a study on the active version links as before", async () => {
    const id = await file(current.code, "01.01.01");
    const { data } = await admin().from("taxonomy_artifacts").select("version_id").eq("id", id!).single();
    expect(data?.version_id).toBe(activeVersion);
  });

  it("a number the pinned version does not have falls back to the active reference model", async () => {
    const id = await file(pinned.code, "02.01.02");
    const { data } = await admin().from("taxonomy_artifacts").select("version_id").eq("id", id!).single();
    expect(data?.version_id).toBe(activeVersion);
  });

  it("reclassifying re-resolves in the pinned version", async () => {
    const { data: d } = await admin().from("documents").insert([{ org_id: org, user_id: lead.id, study_id: pinned.code, status: "Draft",
      artifact_num: "02.01.02", artifact_name: "Protocol" }]).select("id").single();
    docs.push(d!.id);
    const { data } = await admin().from("documents").update({ artifact_num: "01.01.01" }).eq("id", d!.id).select("taxonomy_artifact_id").single();
    expect(data?.taxonomy_artifact_id).toBe(testArtifact);
  });
});
