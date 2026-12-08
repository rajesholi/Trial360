// The Dashboard's completeness (GET /studies/:id/completeness) is the same figure TMF Health shows, for the study and
// per zone, so a study never has two completeness numbers.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as completeness from "@/app/api/v1/studies/[studyId]/completeness/route";
import * as health from "@/app/api/v1/studies/[studyId]/health/route";
import { Fixtures, admin, call, type TestUser } from "./fixtures";

const fx = new Fixtures();
let org: string;
let lead: TestUser, outsider: TestUser;
let study: { id: string; code: string };

beforeAll(async () => {
  org = await fx.org("cmp");
  lead = await fx.user("cmp-lead", { orgId: org, role: "TMF Lead" });
  outsider = await fx.user("cmp-out", { orgId: await fx.org("cmp-other"), role: "TMF Lead" });
  study = await fx.study(org, "cmp");
  await fx.member(org, study.code, lead, "TMF Lead");
  const a = admin();
  // Two Final records in zone 02 and two drafts (one in 02, one in 05).
  for (const [num, status] of [["02.01.02", "Approved"], ["02.01.04", "Approved"], ["02.01.03", "Draft"], ["05.02.07", "Draft"]]) {
    const { error } = await a.from("documents").insert([{ org_id: org, user_id: lead.id, study_id: study.code, artifact_num: num, artifact_name: "Seed",
      status, ...(status === "Approved" ? { approved_at: new Date().toISOString(), approved_by: "seed@example.test" } : {}) }]);
    if (error) throw error;
  }
});

afterAll(async () => {
  await admin().from("documents").delete().eq("org_id", org);
  await fx.cleanup();
});

describe("Dashboard completeness", () => {
  it("matches TMF Health for the study and each zone", async () => {
    const c = await call(completeness.GET, { token: lead.token, params: { studyId: study.id } });
    const h = await call(health.GET, { token: lead.token, params: { studyId: study.id } });
    expect(c.status).toBe(200);
    expect(h.status).toBe(200);
    expect(c.body.completeness).toBe(h.body.values.completeness);
    for (const z of h.body.taxonomy) {
      expect(c.body.zones[z.zone]).toMatchObject({ completeness: z.completeness, total: z.total, final: z.final, missing: z.missing });
    }
    expect(c.body.zones["02"].final).toBe(2);
    expect(c.body.completeness).toBeGreaterThan(0);
    expect(c.body.completeness).toBeLessThanOrEqual(100);
  });

  it("is not available to another organisation", async () => {
    expect((await call(completeness.GET, { token: outsider.token, params: { studyId: study.id } })).status).toBe(404);
  });
});
