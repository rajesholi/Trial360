// Organisation and site setup after invite-only sign-up (migration 20261210000001): POST /api/v1/setup and
// POST /api/v1/site360/setup call create_organisation() / create_site360_workspace(), which only accept an account
// made with that product's sign-up link, run once, audit, and use database dates. Browsers can no longer write
// organisations directly.
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as tmfSetup from "@/app/api/v1/setup/route";
import * as siteSetup from "@/app/api/v1/site360/setup/route";
import { Fixtures, admin, call, type TestUser } from "./fixtures";

const fx = new Fixtures();
const tmfTokens: string[] = [];
const siteTokens: string[] = [];
let tmfUser: TestUser, siteUser: TestUser, noLinkUser: TestUser;
let tmfOrg = "", siteOrg = "", siteStudy = "";

async function tmfLink(userId: string) {
  const token = randomBytes(32).toString("hex");
  const { error } = await admin().from("signup_tokens").insert([{ token, org_name: `test-${fx.runId}-invited`, expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    used_at: new Date().toISOString(), used_by: userId, created_by: "test" }]);
  if (error) throw error;
  tmfTokens.push(token);
}
async function siteLink(userId: string) {
  const token = randomBytes(32).toString("hex");
  const { error } = await admin().from("site360_signup_tokens").insert([{ token, email: `site-${fx.runId}@example.test`, site_name: `test-${fx.runId}-site`,
    used: true, used_at: new Date().toISOString(), used_by: userId, created_by: "test" }]);
  if (error) throw error;
  siteTokens.push(token);
}

const org = { name: `test-${fx.runId}-Northwind`, type: "Sponsor", country: "United States", full_name: "Tess Setup", retention_years: 25, retention_trigger: "study_closeout" };
const site = { site_name: `test-${fx.runId}-Lakeside`, site_code: "lrc-001", country: "United States", city: "Minneapolis", pi_name: "Dr. Pat Lee",
  pi_email: "PI@Lakeside.example", full_name: "Sam Site", study_code: `S-${fx.runId}`, protocol: "", phase: "Phase II", sponsor: "Northwind" };

beforeAll(async () => {
  tmfUser = await fx.user("setup-tmf", { signingReady: false });
  siteUser = await fx.user("setup-site", { signingReady: false });
  noLinkUser = await fx.user("setup-none", { signingReady: false });
  await tmfLink(tmfUser.id);
  await siteLink(siteUser.id);
});

afterAll(async () => {
  const a = admin();
  const orgs = [tmfOrg, siteOrg].filter(Boolean);
  if (orgs.length) {
    for (const t of ["site_members", "site_studies", "sites", "retention_policies"]) await a.from(t).delete().in("org_id", orgs);
    await a.from("studies").delete().in("org_id", orgs);
    orgs.forEach((o) => fx.trackOrg(o));
  }
  if (tmfTokens.length) await a.from("signup_tokens").delete().in("token", tmfTokens);
  if (siteTokens.length) await a.from("site360_signup_tokens").delete().in("token", siteTokens);
  await fx.cleanup();
});

describe("TMF360 organisation setup", () => {
  it("refuses an account without a TMF360 sign-up link", async () => {
    const got = await call(tmfSetup.GET, { token: noLinkUser.token });
    expect(got.status).toBe(200);
    expect(got.body.state).toBe("no_link");
    const posted = await call(tmfSetup.POST, { token: noLinkUser.token, method: "POST", body: org });
    expect(posted.status).toBe(403);
    const direct = await noLinkUser.db.rpc("create_organisation", { p_name: org.name, p_type: org.type, p_country: org.country, p_full_name: "X",
      p_retention_years: 25, p_retention_trigger: "study_closeout" });
    expect(direct.error?.message).toMatch(/sign-up link/);
  });

  it("refuses a Site360 account", async () => {
    expect((await call(tmfSetup.POST, { token: siteUser.token, method: "POST", body: org })).status).toBe(403);
  });

  it("is ready for an invited account, with the name from the link and the country list", async () => {
    const got = await call(tmfSetup.GET, { token: tmfUser.token });
    expect(got.body.state).toBe("ready");
    expect(got.body.invited_name).toBe(`test-${fx.runId}-invited`);
    expect(got.body.countries.some((c: { name: string }) => c.name === "United States")).toBe(true);
  });

  it("rejects bad values", async () => {
    expect((await call(tmfSetup.POST, { token: tmfUser.token, method: "POST", body: { ...org, type: "Regulatory Authority" } })).status).toBe(400);
    expect((await call(tmfSetup.POST, { token: tmfUser.token, method: "POST", body: { ...org, country: "Atlantis" } })).status).toBe(400);
    expect((await call(tmfSetup.POST, { token: tmfUser.token, method: "POST", body: { ...org, retention_years: 0 } })).status).toBe(400);
    expect((await call(tmfSetup.POST, { token: tmfUser.token, method: "POST", body: { ...org, created_at: "2020-01-01" } })).status).toBe(400);
  });

  it("creates the organisation, the administrator, the default retention and an audit entry", async () => {
    const posted = await call(tmfSetup.POST, { token: tmfUser.token, method: "POST", body: org });
    expect(posted.status).toBe(201);
    tmfOrg = posted.body.org_id;

    const a = admin();
    const { data: row } = await a.from("organizations").select("name, type, country, created_by, created_at").eq("id", tmfOrg).single();
    expect(row).toMatchObject({ name: org.name, type: "Sponsor", country: "United States", created_by: tmfUser.id });
    const { data: role } = await a.from("user_roles").select("role, full_name, is_active").eq("user_id", tmfUser.id).single();
    expect(role).toEqual({ role: "System Administrator", full_name: "Tess Setup", is_active: true });
    const { data: policy } = await a.from("retention_policies").select("study_id, years, start_trigger, created_by").eq("org_id", tmfOrg).single();
    expect(policy).toEqual({ study_id: null, years: 25, start_trigger: "study_closeout", created_by: tmfUser.id });
    const { data: audit } = await a.from("audit_trail").select("action, user_id").eq("org_id", tmfOrg);
    const actions = (audit ?? []).map((r) => r.action);
    expect(actions).toContain("organizations.insert");
    expect(actions).toContain("retention_policies.insert");
  });

  it("runs only once per account", async () => {
    expect((await call(tmfSetup.GET, { token: tmfUser.token })).body.state).toBe("done");
    expect((await call(tmfSetup.POST, { token: tmfUser.token, method: "POST", body: org })).status).toBe(409);
  });

  it("browsers can no longer insert, change or delete organisations", async () => {
    const ins = await noLinkUser.db.from("organizations").insert([{ name: `test-${fx.runId}-direct`, created_by: noLinkUser.id }]).select("id");
    expect(ins.error).not.toBeNull();
    await tmfUser.db.from("organizations").update({ name: "Renamed" }).eq("id", tmfOrg);
    await tmfUser.db.from("organizations").delete().eq("id", tmfOrg);
    const { data } = await admin().from("organizations").select("name").eq("id", tmfOrg).single();
    expect(data?.name).toBe(org.name);
    // The creator can still read it.
    const { data: own } = await tmfUser.db.from("organizations").select("id").eq("id", tmfOrg);
    expect(own).toHaveLength(1);
  });
});

describe("Site360 site setup", () => {
  it("refuses a TMF360-only account", async () => {
    expect((await call(siteSetup.GET, { token: noLinkUser.token })).body.state).toBe("no_link");
    expect((await call(siteSetup.POST, { token: noLinkUser.token, method: "POST", body: site })).status).toBe(403);
  });

  it("creates the site organisation, site, study, link and membership with database dates", async () => {
    expect((await call(siteSetup.GET, { token: siteUser.token })).body.state).toBe("ready");
    const posted = await call(siteSetup.POST, { token: siteUser.token, method: "POST", body: site });
    expect(posted.status).toBe(201);
    siteOrg = posted.body.org_id; siteStudy = posted.body.study_id;

    const a = admin();
    const today = new Date().toISOString().slice(0, 10);
    const { data: o } = await a.from("organizations").select("type, name").eq("id", siteOrg).single();
    expect(o).toEqual({ type: "Site", name: site.site_name });
    const { data: role } = await a.from("user_roles").select("role").eq("user_id", siteUser.id).single();
    expect(role?.role).toBe("Site Coordinator");
    const { data: s } = await a.from("sites").select("id, site_code, pi_email, activation_date, created_by").eq("id", posted.body.site_id).single();
    expect(s).toMatchObject({ site_code: "LRC-001", pi_email: "pi@lakeside.example", created_by: siteUser.id });
    expect(Math.abs(Date.parse(s!.activation_date) - Date.parse(today))).toBeLessThanOrEqual(86_400_000);
    const { data: study } = await a.from("studies").select("study_id, phase, sponsor").eq("id", siteStudy).single();
    expect(study).toEqual({ study_id: site.study_code, phase: "Phase II", sponsor: "Northwind" });
    const { data: link } = await a.from("site_studies").select("status").eq("site_id", posted.body.site_id).eq("study_id", siteStudy);
    expect(link).toHaveLength(1);
    const { data: member } = await a.from("site_members").select("role, user_id").eq("site_id", posted.body.site_id);
    expect(member).toEqual([{ role: "CRC", user_id: siteUser.id }]);
  });

  it("runs only once per account", async () => {
    expect((await call(siteSetup.POST, { token: siteUser.token, method: "POST", body: site })).status).toBe(409);
  });
});
