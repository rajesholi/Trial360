// "Talk to sales" form (/contact.html): server-side insert (always New, server time), honeypot, per-email limit,
// and no direct browser access to sales_inquiries. No Resend key in the test environment, so no email is sent.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, anonClient, call, type TestUser } from "./fixtures";
import * as sales from "@/app/api/v1/sales-inquiries/route";
import * as salesStatus from "@/app/api/v1/admin/sales/[id]/status/route";

const run = Math.random().toString(36).slice(2, 10);
const email = `test-${run}-sales@example.test`;
const body = (extra: Record<string, unknown> = {}) => ({
  full_name: `test-${run}`, email, company: "Org", subject: "Pricing", message: "hello", ...extra,
});

const fx = new Fixtures();
let operator: TestUser;
let clientUser: TestUser;

beforeAll(async () => {
  clientUser = await fx.user("sales-client", { orgId: await fx.org("sales-client"), role: "System Administrator" });
  operator = await fx.platformAdmin(await fx.user("sales-operator")); // platform admin with two-factor (aal2)
});

afterAll(async () => {
  // DEV fixtures only (tests refuse any other project).
  await admin().from("sales_inquiries").delete().ilike("email", `test-${run}-%`);
  await admin().from("admin_users").delete().eq("email", operator.email);
  await fx.cleanup();
});

describe("POST /api/v1/admin/sales/:id/status (admin portal → Sales Messages)", () => {
  it("only platform admins can change a message; the database stamps who and when", async () => {
    const created = await call(sales.POST, { method: "POST", body: body({ email: `test-${run}-admin@example.test` }) });
    expect(created.status).toBe(201);
    const id = created.body.id;

    expect((await call(salesStatus.POST, { method: "POST", body: { status: "Closed" }, params: { id } })).status).toBe(401);
    expect((await call(salesStatus.POST, { token: clientUser.token, method: "POST", body: { status: "Closed" }, params: { id } })).status).toBe(403);
    expect((await call(salesStatus.POST, { token: operator.token, method: "POST", body: { status: "Done" }, params: { id } })).status).toBe(400);

    const res = await call(salesStatus.POST, { token: operator.token, method: "POST", body: { status: "Contacted", notes: "called back" }, params: { id } });
    expect(res.status).toBe(200);
    expect(res.body.inquiry).toMatchObject({ status: "Contacted", notes: "called back", updated_by: operator.id });
    expect(res.body.inquiry.updated_at).toBeTruthy();

    // The admin portal reads the list with the admin's own session.
    const { data } = await operator.db.from("sales_inquiries").select("id,status").eq("id", id);
    expect(data).toEqual([{ id, status: "Contacted" }]);
  });

  it("an unknown id is not found", async () => {
    const res = await call(salesStatus.POST, { token: operator.token, method: "POST", body: { status: "Closed" }, params: { id: "00000000-0000-4000-8000-000000000000" } });
    expect(res.status).toBe(404);
  });
});

describe("POST /api/v1/sales-inquiries", () => {
  it("saves a message as New with a server timestamp, whatever the browser sends", async () => {
    const res = await call(sales.POST, { method: "POST", body: body({ status: "Closed", created_at: "2000-01-01T00:00:00Z" }) });
    expect(res.status).toBe(201);
    const { data } = await admin().from("sales_inquiries").select("status,email,full_name,subject,created_at").eq("id", res.body.id).single();
    expect(data).toMatchObject({ status: "New", email, full_name: `test-${run}`, subject: "Pricing" });
    expect(new Date(data!.created_at).getFullYear()).toBeGreaterThan(2020);
  });

  it("rejects a bad email, a missing subject and a missing message", async () => {
    expect((await call(sales.POST, { method: "POST", body: body({ email: "nope" }) })).status).toBe(400);
    expect((await call(sales.POST, { method: "POST", body: body({ subject: "" }) })).status).toBe(400);
    expect((await call(sales.POST, { method: "POST", body: body({ message: "  " }) })).status).toBe(400);
  });

  it("a filled honeypot looks accepted but stores nothing", async () => {
    const count = async () => (await admin().from("sales_inquiries").select("id", { count: "exact", head: true }).ilike("email", email)).count;
    const before = await count();
    const res = await call(sales.POST, { method: "POST", body: body({ website: "http://spam.test" }) });
    expect(res.status).toBe(201);
    expect(await count()).toBe(before);
  });

  it("allows 3 messages per email per day, then refuses", async () => {
    expect((await call(sales.POST, { method: "POST", body: body() })).status).toBe(201);
    expect((await call(sales.POST, { method: "POST", body: body() })).status).toBe(201);
    expect((await call(sales.POST, { method: "POST", body: body() })).status).toBe(429);
  });

  it("anonymous browsers can neither insert nor read", async () => {
    const ins = await anonClient().from("sales_inquiries").insert([{ full_name: "x", email: `test-${run}-direct@example.test`, subject: "s", message: "m" }]);
    expect(ins.error).toBeTruthy();
    const read = await anonClient().from("sales_inquiries").select("id").ilike("email", email);
    expect(read.error || (read.data ?? []).length === 0).toBeTruthy();
  });
});
