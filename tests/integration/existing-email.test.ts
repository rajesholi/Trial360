// Fix 14: one email = one login. An email already used in TMF360 can't be used for Site360 (and the reverse), and
// the person is told why instead of a dead-end "Log in instead" (DEV only).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, call, type TestUser } from "./fixtures";
import * as genSite360 from "@/app/api/generate-site360-token/route";
import * as genTmf from "@/app/api/generate-token/route";
import * as site360Signup from "@/app/api/v1/site360/signup/route";
import * as invitations from "@/app/api/v1/invitations/route";
import { TAKEN_EMAIL_MESSAGE } from "@/lib/api/existingAccount";

const fx = new Fixtures();
let tmfOrg: string;
let siteOrg: string;
let tmfAdmin: TestUser;
let siteCoord: TestUser;
let operator: TestUser;
let participantLogin: { id: string; email: string };
let participantId: string;
const tokens: string[] = [];

async function site360Link(email: string) {
  const token = `f14-${fx.runId}-${tokens.length}-${"x".repeat(24)}`;
  const r = await admin().from("site360_signup_tokens").insert([{ token, site_name: `test-${fx.runId} f14`, email,
    expires_at: new Date(Date.now() + 86_400_000).toISOString(), used: false, created_by: "test" }]);
  if (r.error) throw r.error;
  tokens.push(token);
  return token;
}

beforeAll(async () => {
  tmfOrg = await fx.org("f14-sponsor", "Sponsor");
  siteOrg = await fx.org("f14-site", "Site");
  tmfAdmin = await fx.user("f14-tmf-admin", { orgId: tmfOrg, role: "System Administrator" });
  siteCoord = await fx.user("f14-coord", { orgId: siteOrg, role: "Site Coordinator" });
  operator = await fx.platformAdmin(await fx.user("f14-operator"));
  // A Participant360 login (no organisation role).
  const study = await fx.study(siteOrg, "f14");
  const email = `f14-participant-${fx.runId}@example.test`;
  const u = await admin().auth.admin.createUser({ email, password: `Pw-${fx.runId}-123456`, email_confirm: true });
  if (u.error) throw u.error;
  participantLogin = { id: u.data.user.id, email };
  const p = await admin().from("participants").insert([{ org_id: siteOrg, study_id: study.id, participant_code: `F14-${fx.runId}`, email, status: "enrolled" }]).select("id").single();
  if (p.error) throw p.error;
  participantId = p.data.id;
  const a = await admin().from("p360_accounts").insert([{ org_id: siteOrg, participant_id: participantId, auth_user_id: u.data.user.id, status: "active" }]);
  if (a.error) throw a.error;
});

afterAll(async () => {
  const db = admin();
  if (tokens.length) await db.from("site360_signup_tokens").delete().in("token", tokens);
  await db.from("site360_signup_tokens").delete().like("site_name", `test-${fx.runId}%`);
  await db.from("signup_tokens").delete().like("org_name", `test-${fx.runId}%`);
  if (participantId) {
    await db.from("p360_accounts").delete().eq("participant_id", participantId);
    await db.from("p360_audit_trail").delete().eq("participant_id", participantId);
    await db.from("participants").delete().eq("id", participantId);
  }
  if (participantLogin) await db.auth.admin.deleteUser(participantLogin.id);
  await db.from("user_invitations").delete().in("org_id", [tmfOrg, siteOrg]);
  await db.from("admin_users").delete().eq("email", operator.email);
  await fx.cleanup();
});

describe("platform admin creating a sign-up link", () => {
  it("a Site360 link for an email that has a TMF360 account is refused, naming TMF360", async () => {
    const r = await call(genSite360.POST, { token: operator.token, method: "POST", body: { site_name: `test-${fx.runId} s`, email: tmfAdmin.email } });
    expect(r.status).toBe(409);
    expect(r.body.error.message).toContain("already used for a TMF360 account");
  });

  it("a TMF360 link for a Site360 staff email is refused, naming Site360", async () => {
    const r = await call(genTmf.POST, { token: operator.token, method: "POST", body: { org_name: `test-${fx.runId} t`, email: siteCoord.email } });
    expect(r.status).toBe(409);
    expect(r.body.error.message).toContain("already used for a Site360 account");
  });

  it("a new email still gets a link", async () => {
    const r = await call(genSite360.POST, { token: operator.token, method: "POST", body: { site_name: `test-${fx.runId} n`, email: `f14-new-${fx.runId}@example.test` } });
    expect(r.status).toBe(200);
    expect(r.body.signup_url).toContain("/site360/signup?token=");
  });
});

describe("opening a Site360 sign-up link with an email that already has a login", () => {
  const body = (token: string) => ({ token, full_name: "Test Person", email: "", password: "LongPassword123" });

  it("TMF360 email: explains, offers no 'Log in', and the link is not used up", async () => {
    const token = await site360Link(tmfAdmin.email);
    const r = await call(site360Signup.POST, { method: "POST", body: body(token) });
    expect(r.status).toBe(409);
    expect(r.body.error.message).toContain("already used for a TMF360 account");
    expect(r.body.error.message).not.toContain("Log in");
    expect(r.body.error.details).toEqual({ login: false });
    const { data } = await admin().rpc("check_site360_signup_token", { p_token: token });
    expect(data[0].status).toBe("valid");
  });

  it("Site360 email: logging in is offered, because it works", async () => {
    const token = await site360Link(siteCoord.email);
    const r = await call(site360Signup.POST, { method: "POST", body: body(token) });
    expect(r.status).toBe(409);
    expect(r.body.error.message).toContain("Log in to Site360");
    expect(r.body.error.details).toEqual({ login: true });
  });

  it("participant email: a neutral message, no 'Log in'", async () => {
    const token = await site360Link(participantLogin.email);
    const r = await call(site360Signup.POST, { method: "POST", body: body(token) });
    expect(r.status).toBe(409);
    expect(r.body.error.message).toContain("another Trial360 OS account");
    expect(r.body.error.details).toEqual({ login: false });
  });
});

describe("organisation admin inviting staff", () => {
  it("an email from the other product gets the clear message", async () => {
    const r = await call(invitations.POST, { token: tmfAdmin.token, method: "POST", body: { email: siteCoord.email, full_name: "X", role: "System Administrator" } });
    expect(r.status).toBe(409);
    expect(r.body.error.message).toBe(TAKEN_EMAIL_MESSAGE);
  });

  it("a participant's email is refused without saying it belongs to a participant", async () => {
    const r = await call(invitations.POST, { token: tmfAdmin.token, method: "POST", body: { email: participantLogin.email, full_name: "X", role: "System Administrator" } });
    expect(r.status).toBe(409);
    expect(r.body.error.message).toBe(TAKEN_EMAIL_MESSAGE);
    expect(r.body.error.message.toLowerCase()).not.toContain("participant");
  });
});
