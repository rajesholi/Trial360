// Fix 21: the Site360 study team through POST / PATCH /api/v1/site360/study-team (DEV only).
// Managers only, site's own studies and users only, one membership per person, end with a reason, never deleted,
// times from the server, a person can be added back.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, call, type TestUser } from "./fixtures";
import { PATCH as endMember, POST as addMember } from "@/app/api/v1/site360/study-team/route";

const fx = new Fixtures();
let org: string;
let otherOrg: string;
let siteId: string;
let otherSiteId: string;
let study: { id: string; code: string };
let otherStudy: { id: string; code: string };
let coordinator: TestUser;
let investigator: TestUser;
let outsider: TestUser;
let memberId: string;
const recent = (t: string | null) => !!t && Math.abs(Date.now() - new Date(t).getTime()) < 120_000;
const add = (token: string, body: unknown) => call(addMember, { token, method: "POST", body });
const end = (token: string, body: unknown) => call(endMember, { token, method: "PATCH", body });

beforeAll(async () => {
  org = await fx.org("f21-site", "Site");
  otherOrg = await fx.org("f21-other", "Site");
  coordinator = await fx.user("f21-coord", { orgId: org, role: "Site Coordinator" });
  investigator = await fx.user("f21-inv", { orgId: org, role: "Investigator" });
  outsider = await fx.user("f21-out", { orgId: otherOrg, role: "Site Coordinator" });
  study = await fx.study(org, "f21");
  otherStudy = await fx.study(otherOrg, "f21o");
  const db = admin();
  siteId = (await db.from("sites").insert([{ org_id: org, site_name: `f21-${fx.runId}` }]).select("id").single()).data!.id;
  otherSiteId = (await db.from("sites").insert([{ org_id: otherOrg, site_name: `f21o-${fx.runId}` }]).select("id").single()).data!.id;
  await db.from("site_studies").insert([{ org_id: org, site_id: siteId, study_id: study.id, status: "Active" },
    { org_id: otherOrg, site_id: otherSiteId, study_id: otherStudy.id, status: "Active" }]);
});
afterAll(async () => {
  const db = admin();
  await db.from("study_members").delete().in("study_id", [study.id, otherStudy.id]);
  await db.from("site_studies").delete().in("site_id", [siteId, otherSiteId]);
  await db.from("sites").delete().in("id", [siteId, otherSiteId]);
  await fx.cleanup();
});

describe("Site360 study team", () => {
  it("a coordinator adds a site user with a study role", async () => {
    const r = await add(coordinator.token, { study: study.id, user_id: investigator.id, role: "Sub-Investigator" });
    expect(r.status).toBe(201);
    const row = r.body as { id: string; is_active: boolean; role: string; added_at: string; study_id: string; full_name: string | null };
    memberId = row.id;
    expect(row.is_active).toBe(true);
    expect(row.role).toBe("Sub-Investigator");
    expect(row.study_id).toBe(study.id);
    expect(recent(row.added_at)).toBe(true);
  });

  it("the same person can't be added twice", async () => {
    expect((await add(coordinator.token, { study: study.id, user_id: investigator.id, role: "CRC" })).status).toBe(409);
  });

  it("only site managers can change the team", async () => {
    expect((await add(investigator.token, { study: study.id, user_id: coordinator.id, role: "CRC" })).status).toBe(403);
    expect((await end(investigator.token, { member_id: memberId, reason: "Not allowed" })).status).toBe(403);
  });

  it("only the site's own studies and users", async () => {
    expect((await add(coordinator.token, { study: otherStudy.id, user_id: investigator.id, role: "CRC" })).status).toBe(404);
    expect((await add(coordinator.token, { study: study.id, user_id: outsider.id, role: "CRC" })).status).toBe(400);
    expect((await end(outsider.token, { member_id: memberId, reason: "Other site" })).status).toBe(404);
  });

  it("ending a membership needs a reason, keeps the row and stamps the server time", async () => {
    expect((await end(coordinator.token, { member_id: memberId, reason: "" })).status).toBe(400);
    const r = await end(coordinator.token, { member_id: memberId, reason: "Left the site" });
    expect(r.status).toBe(200);
    const row = (await admin().from("study_members").select("is_active, deactivated_at, deactivation_reason").eq("id", memberId).single()).data!;
    expect(row.is_active).toBe(false);
    expect(row.deactivation_reason).toBe("Left the site");
    expect(recent(row.deactivated_at)).toBe(true);
    expect((await end(coordinator.token, { member_id: memberId, reason: "Again" })).status).toBe(400);
  });

  it("a person whose membership ended can be added back on the same record", async () => {
    const r = await add(coordinator.token, { study: study.id, user_id: investigator.id, role: "CRC" });
    expect(r.status).toBe(200);
    const row = (await admin().from("study_members").select("id, is_active, role, deactivated_at, deactivation_reason").eq("study_id", study.id).eq("user_id", investigator.id).single()).data!;
    expect(row.id).toBe(memberId);
    expect(row.is_active).toBe(true);
    expect(row.role).toBe("CRC");
    expect(row.deactivated_at).toBeNull();
  });

  it("changes are recorded in the audit trail", async () => {
    const { data } = await admin().from("audit_trail").select("id").eq("org_id", org).like("field_changed", "study_members:%");
    expect((data ?? []).length).toBeGreaterThanOrEqual(1);
  });
});
