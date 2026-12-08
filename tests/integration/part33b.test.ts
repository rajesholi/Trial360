// Part 33b — medical device studies: product type (D148), plan items by product type (D149), device pack (D150).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as productType from "@/app/api/v1/studies/[studyId]/product-type/route";
import * as apply from "@/app/api/v1/studies/[studyId]/apply-plan/route";
import * as tpl from "@/app/api/v1/plan-template/route";
import * as pack from "@/app/api/v1/org-document-types/device-pack/route";
import { Fixtures, admin, call, type TestUser } from "./fixtures";

const fx = new Fixtures();
let org: string;
let lead: TestUser, sysAdmin: TestUser, cra: TestUser;
let drugStudy: { id: string; code: string }, deviceStudy: { id: string; code: string };
const DEVICE_ONLY = ["02.01.10", "05.02.19"];

const enabled = async (code: string, nums: string[]) => {
  const { data } = await admin().from("tmf_config").select("artifact_num, is_enabled").eq("study_id", code).eq("type", "artifact").in("artifact_num", nums);
  return Object.fromEntries((data ?? []).map((r) => [r.artifact_num, r.is_enabled]));
};
const placeholderArtifacts = async (studyId: string) => {
  const { data } = await admin().from("placeholders").select("artifact_num").eq("study_id", studyId).neq("status", "cancelled");
  return [...new Set((data ?? []).map((p) => p.artifact_num))].sort();
};

beforeAll(async () => {
  org = await fx.org("p33b");
  lead = await fx.user("p33b-lead", { orgId: org, role: "TMF Lead" });
  sysAdmin = await fx.user("p33b-admin", { orgId: org, role: "System Administrator" });
  cra = await fx.user("p33b-cra", { orgId: org, role: "CRA" });
  drugStudy = await fx.study(org, "DRUG");
  deviceStudy = await fx.study(org, "DEV");
  for (const s of [drugStudy, deviceStudy]) {
    const { error } = await lead.db.rpc("seed_study_tmf_config", { p_study_code: s.code });
    if (error) throw error;
  }
});
afterAll(async () => {
  await admin().from("placeholders").delete().eq("org_id", org);
  await admin().from("plan_template_items").delete().eq("org_id", org);
  await fx.cleanup();
});

describe("study product type (D148)", () => {
  it("new studies are drug studies; the type cannot be written directly", async () => {
    expect((await call(productType.GET, { token: lead.token, params: { studyId: drugStudy.id } })).body.product_type).toBe("drug");
    const { error } = await lead.db.from("studies").update({ product_type: "device" }).eq("id", drugStudy.id);
    expect(error?.message).toMatch(/Product type/);
  });

  it("needs edit rights and a reason", async () => {
    expect((await call(productType.PUT, { token: cra.token, method: "PUT", params: { studyId: deviceStudy.id }, body: { product_type: "device", reason: "CIP is for a device" } })).status).toBe(403);
    expect((await call(productType.PUT, { token: lead.token, method: "PUT", params: { studyId: deviceStudy.id }, body: { product_type: "device", reason: "" } })).status).toBe(400);
  });

  it("a device study switches the device-only artifacts on, a drug study off; both audited", async () => {
    await admin().from("tmf_config").update({ is_enabled: false }).eq("study_id", deviceStudy.code).eq("type", "artifact").in("artifact_num", DEVICE_ONLY);
    const r = await call(productType.PUT, { token: lead.token, method: "PUT", params: { studyId: deviceStudy.id }, body: { product_type: "device", reason: "Investigational device per ISO 14155" } });
    expect(r.status).toBe(200);
    expect(r.body.artifacts_changed).toBe(2);
    expect(await enabled(deviceStudy.code, DEVICE_ONLY)).toEqual({ "02.01.10": true, "05.02.19": true });

    const d = await call(productType.PUT, { token: lead.token, method: "PUT", params: { studyId: drugStudy.id }, body: { product_type: "biologic", reason: "Monoclonal antibody" } });
    expect(d.body.artifacts_changed).toBe(2);
    expect(await enabled(drugStudy.code, DEVICE_ONLY)).toEqual({ "02.01.10": false, "05.02.19": false });

    const { data: audit } = await admin().from("audit_trail").select("study_id, old_value, new_value").eq("action", "Study product type changed").in("study_id", [drugStudy.code, deviceStudy.code]);
    expect(audit).toHaveLength(2);
    expect(audit!.find((a) => a.study_id === deviceStudy.code)!.new_value).toMatch(/^device: Investigational device per ISO 14155 \(2 device-only artifact\(s\) switched on\)$/);
  });
});

describe("plan items by product type (D149) and the device pack (D150)", () => {
  it("installs the device pack once; only roles that manage types and the plan may", async () => {
    expect((await call(pack.POST, { token: cra.token, method: "POST", body: { reason: "Device sponsor" } })).status).toBe(403);
    const first = await call(pack.POST, { token: sysAdmin.token, method: "POST", body: { reason: "First device sponsor" } });
    expect(first.status).toBe(200);
    expect(first.body).toEqual({ document_types: 12, plan_items: 2 });
    expect((await call(pack.POST, { token: sysAdmin.token, method: "POST", body: { reason: "Again" } })).body).toEqual({ document_types: 0, plan_items: 0 });
    const { data: types } = await admin().from("org_document_types").select("name, artifact_num").eq("org_id", org).eq("status", "active");
    expect(types).toContainEqual({ name: "IDE Number Notification", artifact_num: "03.01.03" });
    expect(types).toContainEqual({ name: "Device Accountability Log", artifact_num: "06.01.05" });
  });

  it("applying the plan creates device items only for device studies and drug items only for drug studies", async () => {
    for (const [artifact_num, applies_to] of [["01.01.01", "all"], ["02.01.01", "drug"]] as const) {
      const r = await call(tpl.POST, { token: lead.token, method: "POST", body: { artifact_num, level: "study", applies_to, reason: "Plan for the test" } });
      expect(r.status).toBe(201);
      expect(r.body.applies_to).toBe(applies_to);
    }
    for (const s of [drugStudy, deviceStudy]) expect((await call(apply.POST, { token: lead.token, method: "POST", params: { studyId: s.id } })).status).toBe(200);
    expect(await placeholderArtifacts(drugStudy.id)).toEqual(["01.01.01", "02.01.01"]);
    // The device study gets the "all" item and the study-level device-only artifact (05.02.19 is per site; it has no sites).
    expect(await placeholderArtifacts(deviceStudy.id)).toEqual(["01.01.01", "02.01.10"]);
  });
});
