// Part 35 — leadership users and study users (docs/part35-plan.md D158–D165).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as team from "@/app/api/v1/studies/[studyId]/team/route";
import * as invitations from "@/app/api/v1/invitations/route";
import * as accept from "@/app/api/v1/invitations/accept/route";
import * as memberById from "@/app/api/v1/study-members/[memberId]/route";
import * as access from "@/app/api/v1/users/access/route";
import { Fixtures, admin, anonClient, call, type TestUser } from "./fixtures";

const fx = new Fixtures();
let orgA: string, orgB: string;
let adminA: TestUser, leadA: TestUser, ctmA: TestUser, craA: TestUser, adminB: TestUser;
let s1: { id: string; code: string }, s2: { id: string; code: string }, sB: { id: string; code: string };

const seesStudies = async (db: ReturnType<typeof anonClient>, orgId: string) =>
  ((await db.from("studies").select("study_id").eq("org_id", orgId)).data ?? []).map((s) => s.study_id).sort();
const invite = (u: TestUser, studyId: string, body: Record<string, string>) =>
  call(team.POST, { token: u.token, method: "POST", params: { studyId }, body });

beforeAll(async () => {
  orgA = await fx.org("p35a");
  orgB = await fx.org("p35b");
  adminA = await fx.user("p35-admin", { orgId: orgA, role: "System Administrator" });
  leadA = await fx.user("p35-lead", { orgId: orgA, role: "TMF Lead" });
  ctmA = await fx.user("p35-ctm", { orgId: orgA, role: "Clinical Trial Manager" });
  craA = await fx.user("p35-cra", { orgId: orgA, role: "CRA" });
  adminB = await fx.user("p35-admin-b", { orgId: orgB, role: "System Administrator" });
  s1 = await fx.study(orgA, "T1");
  s2 = await fx.study(orgA, "T2");
  sB = await fx.study(orgB, "TB");
  await fx.member(orgA, s1.code, ctmA, "Clinical Trial Manager");
});
afterAll(async () => {
  await admin().from("study_members").delete().eq("org_id", orgA);
  await fx.cleanup();
});

describe("platform invitations are leadership only (D159)", () => {
  it("refuses a study role at platform level and points to the study", async () => {
    const r = await call(invitations.POST, { token: adminA.token, method: "POST", body: { email: `p35-x-${fx.runId}@example.test`, role: "CRA" } });
    expect(r.status).toBe(403);
    expect(JSON.stringify(r.body)).toMatch(/Access → Study members/);
  });
  it("accepts a leadership role", async () => {
    const email = `p35-lead2-${fx.runId}@example.test`;
    fx.trackEmail(email);
    const r = await call(invitations.POST, { token: adminA.token, method: "POST", body: { email, role: "TMF Lead" } });
    expect(r.status).toBe(201);
  });
});

describe("study invitations (D160)", () => {
  it("only user managers can invite; another organisation's study is not found", async () => {
    expect((await invite(craA, s1.id, { email: "y@example.test", role: "CRA" })).status).toBe(403);
    expect((await invite(ctmA, s1.id, { email: "y@example.test", role: "CRA" })).status).toBe(403);
    expect((await invite(adminB, s1.id, { email: "y@example.test", role: "CRA" })).status).toBe(404);
  });

  it("refuses leadership roles and leadership accounts at study level", async () => {
    const role = await invite(leadA, s1.id, { email: `p35-y-${fx.runId}@example.test`, role: "Sponsor Admin" });
    expect(role.status).toBe(400);
    const account = await invite(leadA, s1.id, { email: adminA.email, role: "CRA" });
    expect(account.status).toBe(409);
    expect(JSON.stringify(account.body)).toMatch(/already sees every study/);
  });

  it("refuses an email from another organisation", async () => {
    expect((await invite(leadA, s1.id, { email: adminB.email, role: "CRA" })).status).toBe(409);
  });

  it("a new person invited to one study sees only that study, and lands in it", async () => {
    const email = `p35-new-${fx.runId}@example.test`;
    fx.trackEmail(email);
    const r = await invite(leadA, s2.id, { email, full_name: "Stu Dee", role: "CRA" });
    expect(r.status).toBe(201);
    expect(r.body.kind).toBe("invitation");
    const list = await call(team.GET, { token: leadA.token, params: { studyId: s2.id } });
    expect(list.body.invitations.some((i: { email: string }) => i.email === email)).toBe(true);

    const token = new URL(r.body.inviteUrl).searchParams.get("token")!;
    const password = `Pw-${fx.runId}-secret`;
    expect((await call(accept.POST, { method: "POST", body: { token, password } })).status).toBe(200);
    const db = anonClient();
    const { data: session } = await db.auth.signInWithPassword({ email, password });
    const { data: m } = await admin().from("study_members").select("study_id, role, party_id").eq("user_id", session.user!.id).single();
    expect(m).toMatchObject({ study_id: s2.code, role: "CRA", party_id: null });
    expect(await seesStudies(db, orgA)).toEqual([s2.code]);
  });

  it("an existing study user is added to one more study, keeping their role; not twice", async () => {
    const r = await invite(leadA, s2.id, { email: ctmA.email, role: "CRA" });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ kind: "member", note: "Kept their organisation role, Clinical Trial Manager." });
    expect(await seesStudies(ctmA.db, orgA)).toEqual([s1.code, s2.code].sort());
    expect((await invite(leadA, s2.id, { email: ctmA.email, role: "CRA" })).status).toBe(409);
    const { data: audit } = await admin().from("audit_trail").select("action").eq("org_id", orgA).eq("study_id", s2.code).eq("action", "Study member added");
    expect(audit?.length).toBeGreaterThanOrEqual(1);
  });

  it("the team list shows members and leadership (read-only), not CRO staff", async () => {
    const list = await call(team.GET, { token: leadA.token, params: { studyId: s2.id } });
    expect(list.status).toBe(200);
    expect(list.body.members.some((m: { email: string }) => m.email === ctmA.email)).toBe(true);
    const leaders = list.body.leadership.map((l: { email: string }) => l.email);
    expect(leaders).toEqual(expect.arrayContaining([adminA.email, leadA.email]));
    expect(list.body.roles).not.toContain("TMF Lead");
    expect(list.body.roles).toContain("CRA");
  });

  it("removing a member from a study ends their access to it, with a reason", async () => {
    const { data: m } = await admin().from("study_members").select("id").eq("user_id", ctmA.id).eq("study_id", s2.code).single();
    const r = await call(memberById.PATCH, { token: leadA.token, method: "PATCH", params: { memberId: m!.id }, body: { action: "revoke", reason: "Moved to another programme" } });
    expect(r.status).toBe(200);
    expect(await seesStudies(ctmA.db, orgA)).toEqual([s1.code]);
  });

  it("study users cannot add themselves to a study by writing the table", async () => {
    const { error } = await craA.db.from("study_members").insert([{ org_id: orgA, study_id: s1.code, user_id: craA.id, email: craA.email, role: "CRA", is_active: true }]);
    expect(error).not.toBeNull();
    expect(await seesStudies(craA.db, orgA)).toEqual([]);
  });
});

describe("access summary (D165)", () => {
  it("shows all studies for leadership, the studies of a study user, and none for a user with no study", async () => {
    expect((await call(access.GET, { token: craA.token })).status).toBe(403);
    const r = await call(access.GET, { token: adminA.token });
    expect(r.status).toBe(200);
    const by = new Map(r.body.data.map((u: { user_id: string; access: unknown }) => [u.user_id, u.access]));
    expect(by.get(leadA.id)).toBe("all");
    expect(by.get(ctmA.id)).toEqual([s1.code]);
    expect(by.get(craA.id)).toEqual([]);
    expect(by.has(adminB.id)).toBe(false);
    void sB;
  });
});
