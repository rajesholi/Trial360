// Part 43 Step A (docs/part43-plan.md): the /admin console reads every organisation through /api/v1/admin/*,
// platform admins only, and every call is logged in admin_access_log. Log rows are append-only and stay on DEV.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, apiRequest, call, type TestUser } from "./fixtures";
import * as overview from "@/app/api/v1/admin/overview/route";
import * as orgs from "@/app/api/v1/admin/orgs/route";
import * as users from "@/app/api/v1/admin/users/route";
import * as studies from "@/app/api/v1/admin/studies/route";
import * as tickets from "@/app/api/v1/admin/tickets/route";
import * as adminReplies from "@/app/api/v1/admin/tickets/[id]/replies/route";
import * as adminStatus from "@/app/api/v1/admin/tickets/[id]/status/route";
import * as deactivate from "@/app/api/v1/admin/users/[userId]/deactivate/route";
import * as demoStatus from "@/app/api/v1/admin/demos/[id]/status/route";
import * as clientReplies from "@/app/api/v1/support-tickets/[id]/replies/route";
import * as orgDetail from "@/app/api/v1/admin/orgs/[id]/route";
import * as genToken from "@/app/api/generate-token/route";
import * as aiCosts from "@/app/api/v1/admin/ai-costs/route";
import * as aiLimit from "@/app/api/v1/admin/orgs/[id]/ai-limit/route";

const fx = new Fixtures();
let clientOrg: string;
let clientUser: TestUser;
let clientStudy: { id: string; code: string };
let operator: TestUser;
let ticketId: string;
let clientViewer: TestUser;
let outsider: TestUser;
let demoId: string;

const routes = { overview: overview.GET, orgs: orgs.GET, users: users.GET, studies: studies.GET, tickets: tickets.GET };

beforeAll(async () => {
  clientOrg = await fx.org("admin-client");
  clientUser = await fx.user("admin-client-user", { orgId: clientOrg, role: "System Administrator" });
  clientStudy = await fx.study(clientOrg, "admin-client-study");
  const t = await admin().from("support_tickets").insert([{
    org_id: clientOrg, created_by: clientUser.id, created_by_email: clientUser.email, title: `test-${fx.runId} ticket`,
    description: "help", priority: "Low", status: "Open",
  }]).select("id").single();
  if (t.error) throw t.error;
  ticketId = t.data.id;
  clientViewer = await fx.user("admin-client-viewer", { orgId: clientOrg, role: "CRA" });
  outsider = await fx.user("admin-outsider", { orgId: await fx.org("admin-outsider"), role: "System Administrator" });
  const d = await admin().from("demo_requests").insert([{ full_name: `test-${fx.runId}`, email: `test-${fx.runId}@example.test`, organisation: "x", status: "Pending" }]).select("id").single();
  if (d.error) throw d.error;
  demoId = d.data.id;
  // The operator belongs to no organisation, like a platform admin who is not a client.
  operator = await fx.user("admin-operator");
  operator = await fx.platformAdmin(operator); // Part 44: admin with two-factor (aal2)
});

afterAll(async () => {
  await admin().from("admin_users").delete().eq("email", operator.email);
  await admin().from("signup_tokens").delete().eq("demo_request_id", demoId);
  await admin().from("signup_tokens").delete().like("org_name", `test-${fx.runId}%`);
  await admin().from("demo_requests").delete().eq("id", demoId);
  await admin().from("support_tickets").delete().eq("id", ticketId);
  await admin().from("trinity_budgets").delete().eq("org_id", clientOrg);
  await fx.cleanup();
});

describe("access", () => {
  it("every admin route refuses a signed-out caller and a client user", async () => {
    for (const handler of Object.values(routes)) {
      expect((await call(handler, {})).status).toBe(401);
      expect((await call(handler, { token: clientUser.token })).status).toBe(403);
    }
  });
});

describe("cross-organisation view", () => {
  it("the operator sees a client organisation they are not a member of, with its counts", async () => {
    const res = await call(orgs.GET, { token: operator.token });
    expect(res.status).toBe(200);
    const row = res.body.orgs.find((o: { id: string }) => o.id === clientOrg);
    expect(row).toMatchObject({ user_count: 2, study_count: 1 });
  });

  it("users, studies and tickets include the client's rows with the org name", async () => {
    const u = await call(users.GET, { token: operator.token });
    const user = u.body.users.find((r: { user_id: string }) => r.user_id === clientUser.id);
    expect(user).toMatchObject({ email: clientUser.email, org_name: `test-${fx.runId}-admin-client` });
    expect(user.last_sign_in_at).toBeTruthy();

    const s = await call(studies.GET, { token: operator.token });
    expect(s.body.studies.some((r: { id: string; org_id: string }) => r.id === clientStudy.id && r.org_id === clientOrg)).toBe(true);

    const t = await call(tickets.GET, { token: operator.token });
    expect(t.body.tickets.find((r: { id: string }) => r.id === ticketId)).toMatchObject({ org_name: `test-${fx.runId}-admin-client` });
  });

  it("the overview counts every organisation, not just the operator's", async () => {
    const res = await call(overview.GET, { token: operator.token });
    expect(res.status).toBe(200);
    const { count } = await admin().from("organizations").select("id", { count: "exact", head: true });
    expect(res.body.counts.orgs).toBe(count);
    expect(res.body.counts.open_tickets).toBeGreaterThanOrEqual(1);
  });
});

describe("access log", () => {
  it("each call is logged with the admin and the route, and the log cannot be changed", async () => {
    const before = new Date(Date.now() - 1000).toISOString();
    await call(orgs.GET, { token: operator.token });
    const { data } = await admin().from("admin_access_log").select("id,admin_email,route,created_at")
      .eq("admin_user_id", operator.id).gte("created_at", before);
    expect(data?.some((r) => r.admin_email === operator.email && r.route.startsWith("GET "))).toBe(true);

    const upd = await admin().from("admin_access_log").update({ route: "tampered" }).eq("id", data![0].id);
    expect(upd.error?.message).toMatch(/append-only/);
    const del = await admin().from("admin_access_log").delete().eq("id", data![0].id);
    expect(del.error?.message).toMatch(/append-only/);
  });

  it("a refused caller leaves no log row", async () => {
    await call(orgs.GET, { token: clientUser.token });
    const { count } = await admin().from("admin_access_log").select("id", { count: "exact", head: true }).eq("admin_user_id", clientUser.id);
    expect(count).toBe(0);
  });
});

// ---- Part 43 Step B: admin actions through audited server routes ----

async function lastAudit(orgId: string, action: string) {
  const { data } = await admin().from("audit_trail").select("user_id,user_email,action,old_value,new_value,signature_reason,created_at")
    .eq("org_id", orgId).eq("action", action).order("sequence_no", { ascending: false }).limit(1);
  return data?.[0];
}

describe("Step B: ticket replies and status", () => {
  it("a client user cannot use the admin action routes", async () => {
    const params = { id: ticketId };
    expect((await call(adminReplies.POST, { token: clientUser.token, method: "POST", body: { body: "x" }, params })).status).toBe(403);
    expect((await call(adminStatus.POST, { token: clientUser.token, method: "POST", body: { status: "Resolved" }, params })).status).toBe(403);
  });

  it("support replies to a client's ticket: a staff row with server time, ticket In progress, client audit entry", async () => {
    const res = await call(adminReplies.POST, { token: operator.token, method: "POST", body: { body: "We are on it" }, params: { id: ticketId } });
    expect(res.status).toBe(201);
    expect(res.body.reply).toMatchObject({ is_staff: true, author_email: operator.email, body: "We are on it" });
    expect(Math.abs(Date.parse(res.body.reply.created_at) - Date.now())).toBeLessThan(60_000);
    expect(res.body.status).toBe("In progress");
    const audit = await lastAudit(clientOrg, "Support replied to ticket");
    expect(audit).toMatchObject({ user_id: operator.id, user_email: operator.email, new_value: "We are on it" });
  });

  it("the client sees the staff reply and replies as themselves; they cannot pose as staff", async () => {
    const got = await call(clientReplies.GET, { token: clientUser.token, params: { id: ticketId } });
    expect(got.status).toBe(200);
    expect(got.body.replies.some((r: { is_staff: boolean; body: string }) => r.is_staff && r.body === "We are on it")).toBe(true);

    const mine = await call(clientReplies.POST, { token: clientUser.token, method: "POST", body: { body: "Thanks" }, params: { id: ticketId } });
    expect(mine.status).toBe(201);
    expect(mine.body.reply).toMatchObject({ is_staff: false, author_email: clientUser.email });

    const forged = await clientUser.db.from("support_ticket_replies").insert([{
      ticket_id: ticketId, org_id: clientOrg, author_id: clientUser.id, author_email: "support@trial360os.com", is_staff: true, body: "forged",
    }]);
    expect(forged.error).toBeTruthy();
  });

  it("another organisation, and a non-manager who did not raise the ticket, get not-found", async () => {
    expect((await call(clientReplies.GET, { token: outsider.token, params: { id: ticketId } })).status).toBe(404);
    expect((await call(clientReplies.GET, { token: clientViewer.token, params: { id: ticketId } })).status).toBe(404);
  });

  it("the admin ticket list carries reply rows, and reply rows cannot be changed", async () => {
    const t = await call(tickets.GET, { token: operator.token });
    const row = t.body.tickets.find((r: { id: string }) => r.id === ticketId);
    expect(row.replies.map((r: { body: string }) => r.body)).toEqual(expect.arrayContaining(["We are on it", "Thanks"]));
    const upd = await admin().from("support_ticket_replies").update({ body: "edited" }).eq("ticket_id", ticketId);
    expect(upd.error?.message).toMatch(/append-only/);
  });

  it("support changes the status: audited old → new, resolved_at stamped by the database; the same status is a no-op", async () => {
    const res = await call(adminStatus.POST, { token: operator.token, method: "POST", body: { status: "Resolved" }, params: { id: ticketId } });
    expect(res.body).toMatchObject({ status: "Resolved", changed: true });
    expect(await lastAudit(clientOrg, "Support changed ticket status")).toMatchObject({ old_value: "In progress", new_value: "Resolved", user_id: operator.id });
    const { data } = await admin().from("support_tickets").select("resolved_at").eq("id", ticketId).single();
    expect(data?.resolved_at).toBeTruthy();
    const again = await call(adminStatus.POST, { token: operator.token, method: "POST", body: { status: "Resolved" }, params: { id: ticketId } });
    expect(again.body.changed).toBe(false);
  });
});

describe("Step B: deactivate a user", () => {
  it("needs a reason, then deactivates only that org's role and audits the reason in the client's trail", async () => {
    const params = { userId: clientViewer.id };
    expect((await call(deactivate.POST, { token: operator.token, method: "POST", body: { org_id: clientOrg }, params })).status).toBe(400);
    expect((await call(deactivate.POST, { token: clientUser.token, method: "POST", body: { org_id: clientOrg, reason: "left the company" }, params })).status).toBe(403);

    const res = await call(deactivate.POST, { token: operator.token, method: "POST", body: { org_id: clientOrg, reason: "left the company" }, params });
    expect(res.status).toBe(200);
    const { data } = await admin().from("user_roles").select("is_active").eq("user_id", clientViewer.id).eq("org_id", clientOrg).single();
    expect(data?.is_active).toBe(false);
    expect(await lastAudit(clientOrg, "User deactivated by platform support")).toMatchObject({
      user_id: operator.id, signature_reason: "left the company", new_value: "CRA (inactive)",
    });
    // The existing access-audit trigger entry names the admin, not "system".
    expect(await lastAudit(clientOrg, "User deactivated")).toMatchObject({ user_email: operator.email });
    // Only the server can call the database function.
    const direct = await clientUser.db.rpc("admin_deactivate_user_role", { p_role_id: clientUser.id, p_admin_id: clientUser.id, p_admin_email: operator.email, p_reason: "nope" });
    expect(direct.error).toBeTruthy();

    expect((await call(deactivate.POST, { token: operator.token, method: "POST", body: { org_id: clientOrg, reason: "again" }, params })).status).toBe(409);
  });
});

describe("Step B: demo request status", () => {
  it("support confirms a demo; the database records who confirmed it", async () => {
    const res = await call(demoStatus.POST, { token: operator.token, method: "POST", body: { status: "Confirmed", notes: "call booked" }, params: { id: demoId } });
    expect(res.status).toBe(200);
    expect(res.body.demo).toMatchObject({ status: "Confirmed", notes: "call booked", confirmed_by: operator.email });
    expect((await call(demoStatus.POST, { token: clientUser.token, method: "POST", body: { status: "Cancelled" }, params: { id: demoId } })).status).toBe(403);
  });
});

// ---- Part 43 Step C: client detail page and demo → link → org ----

describe("Step C: client detail", () => {
  it("Convert to Client stores the demo on the link and marks the demo Converted", async () => {
    // Fix 14: a link can't be made for an email that already has a login, so the link uses a fresh address; the
    // client user is then recorded as the one who used it.
    const res = await call(genToken.POST, { token: operator.token, method: "POST", body: { org_name: `test-${fx.runId}-conv`, email: `test-${fx.runId}-conv@example.test`, demo_request_id: demoId } });
    expect(res.status).toBe(200);
    const { data: link } = await admin().from("signup_tokens").select("demo_request_id").eq("token", res.body.token).single();
    expect(link?.demo_request_id).toBe(demoId);
    const { data: demo } = await admin().from("demo_requests").select("status").eq("id", demoId).single();
    expect(demo?.status).toBe("Converted");
    // As if the client signed up with it and set up the organisation.
    await admin().from("signup_tokens").update({ used_by: clientUser.id, used_at: new Date().toISOString() }).eq("token", res.body.token);
    await admin().from("organizations").update({ created_by: clientUser.id }).eq("id", clientOrg);
  });

  it("client users and unknown ids are refused", async () => {
    expect((await call(orgDetail.GET, { token: clientUser.token, params: { id: clientOrg } })).status).toBe(403);
    expect((await call(orgDetail.GET, { token: operator.token, params: { id: "00000000-0000-0000-0000-000000000000" } })).status).toBe(404);
  });

  it("the operator sees users, studies, tickets and the onboarding timeline, and the view is logged against the org", async () => {
    const res = await call(orgDetail.GET, { token: operator.token, params: { id: clientOrg } });
    expect(res.status).toBe(200);
    expect(res.body.org.id).toBe(clientOrg);
    expect(res.body.users.find((u: { user_id: string }) => u.user_id === clientUser.id)).toMatchObject({ is_founder: true });
    expect(res.body.studies.map((s: { id: string }) => s.id)).toContain(clientStudy.id);
    expect(res.body.tickets.map((t: { id: string }) => t.id)).toContain(ticketId);

    const steps = Object.fromEntries(res.body.onboarding.map((s: { key: string; at: string | null; detail: string | null }) => [s.key, s]));
    expect(steps.demo.at).toBeTruthy();
    expect(steps.demo.detail).not.toMatch(/matched by email/);
    expect(steps.link.at).toBeTruthy();
    expect(steps.account.at).toBeTruthy();
    expect(steps.org.at).toBeTruthy();
    expect(steps.study.at).toBeTruthy();
    expect(steps.document.at).toBeNull();

    const { data } = await admin().from("admin_access_log").select("target_org_id").eq("admin_user_id", operator.id)
      .eq("target_org_id", clientOrg).limit(1);
    expect(data?.length).toBe(1);
  });
});

describe("AI costs (internal to Trial360)", () => {
  it("client users, System Administrators included, cannot see costs or set limits", async () => {
    expect((await call(aiCosts.GET, { token: clientUser.token })).status).toBe(403);
    expect((await call(aiLimit.PUT, { token: clientUser.token, method: "PUT", params: { id: clientOrg }, body: { monthly_limit_usd: 500, reason: "Raise it" } })).status).toBe(403);
  });

  it("the operator sets an organisation's limit with a reason; the change is kept and shown with the month's costs", async () => {
    expect((await call(aiLimit.PUT, { token: operator.token, method: "PUT", params: { id: clientOrg }, body: { monthly_limit_usd: 75, reason: "x" } })).status).toBe(400);
    const res = await call(aiLimit.PUT, { token: operator.token, method: "PUT", params: { id: clientOrg }, body: { monthly_limit_usd: 75, reason: "Pilot agreed" } });
    expect(res.status).toBe(200);
    const { data: b } = await admin().from("trinity_budgets").select("monthly_limit_usd, updated_by").eq("org_id", clientOrg).single();
    expect(Number(b!.monthly_limit_usd)).toBe(75);
    expect(b!.updated_by).toBe(operator.id);
    const costs = await call(aiCosts.GET, { token: operator.token });
    expect(costs.status).toBe(200);
    expect(costs.body.orgs.find((o: { org_id: string }) => o.org_id === clientOrg)).toMatchObject({ limit_usd: 75, limit_set: true, spent_usd: 0 });
    expect(costs.body.changes[0]).toMatchObject({ new_limit_usd: 75, old_limit_usd: 50, reason: "Pilot agreed", changed_by_email: operator.email });
    expect(costs.body.homepage).toHaveProperty("cost_usd");
    expect((await aiCosts.GET(apiRequest("/api/v1/admin/ai-costs?month=2026-13", { token: operator.token }))).status).toBe(400);
  });
});
