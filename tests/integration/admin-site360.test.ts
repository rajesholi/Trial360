// Part 43 F (docs/part43-plan.md): /site360/admin reads every Site360 site through /api/v1/admin/site360/*, using
// Site360's own tables; ticket replies are stamped by the server; the public Site360 demo form posts to the server.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, anonClient, call, type TestUser } from "./fixtures";
import * as overview from "@/app/api/v1/admin/site360/overview/route";
import * as sitesRoute from "@/app/api/v1/admin/site360/sites/route";
import * as usersRoute from "@/app/api/v1/admin/site360/users/route";
import * as studiesRoute from "@/app/api/v1/admin/site360/studies/route";
import * as ticketsRoute from "@/app/api/v1/admin/site360/tickets/route";
import * as ticketStatus from "@/app/api/v1/admin/site360/tickets/[id]/status/route";
import * as ticketReply from "@/app/api/v1/admin/site360/tickets/[id]/replies/route";
import * as demoStatus from "@/app/api/v1/admin/site360/demos/[id]/status/route";
import * as publicDemo from "@/app/api/v1/site360/demo-requests/route";
import * as genToken from "@/app/api/generate-site360-token/route";

const fx = new Fixtures();
let siteOrg: string;
let siteId: string;
let study: { id: string; code: string };
let coordinator: TestUser;
let operator: TestUser;
let ticketId: string;
let demoId: string;
const siteName = () => `test-${fx.runId}-Site`;
const leadEmail = () => `test-${fx.runId}-s3lead@example.test`;

beforeAll(async () => {
  siteOrg = await fx.org("s3-site", "Site");
  coordinator = await fx.user("s3-coordinator", { orgId: siteOrg, role: "Site Coordinator" });
  study = await fx.study(siteOrg, "s3-study");
  const s = await admin().from("sites").insert([{ org_id: siteOrg, site_name: siteName(), site_code: "S3", country: "US", city: "Austin" }]).select("id").single();
  if (s.error) throw s.error;
  siteId = s.data.id;
  const l = await admin().from("site_studies").insert([{ site_id: siteId, study_id: study.id, org_id: siteOrg }]);
  if (l.error) throw l.error;
  const t = await admin().from("site360_support_tickets").insert([{ org_id: siteOrg, site_id: siteId, created_by_email: coordinator.email, title: `test-${fx.runId} s3 ticket`, description: "help", priority: "High", status: "Open" }]).select("id").single();
  if (t.error) throw t.error;
  ticketId = t.data.id;
  const d = await admin().from("site360_demo_requests").insert([{ name: `test-${fx.runId}`, email: leadEmail(), site_name: siteName(), status: "Pending" }]).select("id").single();
  if (d.error) throw d.error;
  demoId = d.data.id;
  operator = await fx.user("s3-operator");
  operator = await fx.platformAdmin(operator); // Part 44: admin with two-factor (aal2)
});

afterAll(async () => {
  await admin().from("admin_users").delete().eq("email", operator.email);
  await admin().from("site360_signup_tokens").delete().eq("demo_request_id", demoId);
  await admin().from("site360_demo_requests").delete().ilike("email", `test-${fx.runId}-%`);
  await admin().from("site360_support_tickets").delete().eq("id", ticketId);
  await admin().from("site_studies").delete().eq("site_id", siteId);
  await admin().from("sites").delete().eq("id", siteId);
  await fx.cleanup();
});

describe("Site360 admin reads", () => {
  it("refuse a signed-out caller and a site user", async () => {
    for (const h of [overview.GET, sitesRoute.GET, usersRoute.GET, studiesRoute.GET, ticketsRoute.GET]) {
      expect((await call(h, {})).status).toBe(401);
      expect((await call(h, { token: coordinator.token })).status).toBe(403);
    }
  });

  it("show a site the operator is not a member of, with its study, user and ticket", async () => {
    const s = await call(sitesRoute.GET, { token: operator.token });
    expect(s.body.sites.find((r: { id: string }) => r.id === siteId)).toMatchObject({ site_name: siteName(), study_count: 1, user_count: 1 });
    const u = await call(usersRoute.GET, { token: operator.token });
    expect(u.body.users.find((r: { user_id: string }) => r.user_id === coordinator.id)).toMatchObject({ org_name: siteName() });
    const st = await call(studiesRoute.GET, { token: operator.token });
    expect(st.body.studies.find((r: { id: string }) => r.id === study.id)).toMatchObject({ org_name: siteName() });
    const t = await call(ticketsRoute.GET, { token: operator.token });
    expect(t.body.tickets.find((r: { id: string }) => r.id === ticketId)).toMatchObject({ org_name: siteName(), status: "Open" });
    const ov = await call(overview.GET, { token: operator.token });
    expect(ov.body.counts.sites).toBeGreaterThanOrEqual(1);
  });
});

describe("Site360 admin actions", () => {
  it("a staff reply is stamped by the server and moves the ticket to In progress", async () => {
    expect((await call(ticketReply.POST, { token: coordinator.token, method: "POST", body: { body: "x" }, params: { id: ticketId } })).status).toBe(403);
    const res = await call(ticketReply.POST, { token: operator.token, method: "POST", body: { body: "On it" }, params: { id: ticketId } });
    expect(res.status).toBe(201);
    expect(res.body.status).toBe("In progress");
    const today = new Date().toISOString().slice(0, 10);
    expect(res.body.earlier_replies).toMatch(new RegExp(`\\[${today} \\d\\d:\\d\\d:\\d\\d UTC - ${operator.email.replace(/[.]/g, "\\.")} \\(Site360 Support\\)\\]: On it$`));
  });

  it("status changes, and the database stamps resolved_at", async () => {
    const res = await call(ticketStatus.POST, { token: operator.token, method: "POST", body: { status: "Resolved" }, params: { id: ticketId } });
    expect(res.status).toBe(200);
    const { data } = await admin().from("site360_support_tickets").select("status,resolved_at").eq("id", ticketId).single();
    expect(data?.status).toBe("Resolved");
    expect(data?.resolved_at).toBeTruthy();
  });

  it("confirming a demo records the operator; Convert to Client links the demo and marks it Converted", async () => {
    const c = await call(demoStatus.POST, { token: operator.token, method: "POST", body: { status: "Confirmed", notes: "booked" }, params: { id: demoId } });
    expect(c.body.demo).toMatchObject({ status: "Confirmed", notes: "booked", confirmed_by: operator.email });
    const g = await call(genToken.POST, { token: operator.token, method: "POST", body: { site_name: siteName(), email: leadEmail(), demo_request_id: demoId } });
    expect(g.status).toBe(200);
    const { data: link } = await admin().from("site360_signup_tokens").select("demo_request_id").eq("token", g.body.token).single();
    expect(link?.demo_request_id).toBe(demoId);
    const { data: demo } = await admin().from("site360_demo_requests").select("status").eq("id", demoId).single();
    expect(demo?.status).toBe("Converted");
  });
});

describe("public Site360 demo form", () => {
  const body = (extra: Record<string, unknown> = {}) => ({
    name: "Lead", email: `test-${fx.runId}-form@example.test`, site_name: "Clinic", role: "CRC", country: "US",
    studies_count: "1-3", selected_date: "2026-12-01", selected_time: "10:00 AM", ...extra,
  });

  it("saves as Pending, ignores a filled honeypot, and limits 3 per email per day", async () => {
    const first = await call(publicDemo.POST, { method: "POST", body: body({ status: "Converted" }) });
    expect(first.status).toBe(201);
    const { data } = await admin().from("site360_demo_requests").select("status").eq("id", first.body.id).single();
    expect(data?.status).toBe("Pending");
    expect((await call(publicDemo.POST, { method: "POST", body: body({ website: "spam" }) })).status).toBe(201);
    expect((await call(publicDemo.POST, { method: "POST", body: body() })).status).toBe(201);
    expect((await call(publicDemo.POST, { method: "POST", body: body() })).status).toBe(201);
    expect((await call(publicDemo.POST, { method: "POST", body: body() })).status).toBe(429);
    const { count } = await admin().from("site360_demo_requests").select("id", { count: "exact", head: true }).ilike("email", `test-${fx.runId}-form@example.test`);
    expect(count).toBe(3);
  });

  it("the browser can no longer insert directly once the policies are dropped", async () => {
    const { error } = await anonClient().from("site360_demo_requests").insert([{ name: "x", email: `test-${fx.runId}-direct@example.test`, status: "Pending" }]);
    expect(error).toBeTruthy();
  });
});
