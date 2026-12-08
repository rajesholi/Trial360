// Part 43 E: the public "Book a demo" route. Server-side insert (always Pending), honeypot, per-email limit.
// No Resend key in the test environment, so no email is sent.
import { afterAll, describe, expect, it } from "vitest";
import { admin, anonClient, call } from "./fixtures";
import * as demo from "@/app/api/v1/demo-requests/route";

const run = Math.random().toString(36).slice(2, 10);
const email = `test-${run}-demo@example.test`;
const body = (extra: Record<string, unknown> = {}) => ({
  full_name: `test-${run}`, email, organisation: "Org", role: "Sponsor", trial_phase: "Phase II", team_size: "6-20",
  message: "hello", selected_date: "2026-12-01", selected_time: "10:00 AM", ...extra,
});

afterAll(async () => {
  await admin().from("demo_requests").delete().ilike("email", `test-${run}-%`);
});

describe("POST /api/v1/demo-requests", () => {
  it("saves a request as Pending, whatever status the browser sends", async () => {
    const res = await call(demo.POST, { method: "POST", body: body({ status: "Confirmed" }) });
    expect(res.status).toBe(201);
    const { data } = await admin().from("demo_requests").select("status,email,full_name").eq("id", res.body.id).single();
    expect(data).toMatchObject({ status: "Pending", email, full_name: `test-${run}` });
  });

  it("rejects a bad email and a missing date", async () => {
    expect((await call(demo.POST, { method: "POST", body: body({ email: "nope" }) })).status).toBe(400);
    expect((await call(demo.POST, { method: "POST", body: body({ selected_date: "" }) })).status).toBe(400);
  });

  it("a filled honeypot looks accepted but stores nothing", async () => {
    const before = (await admin().from("demo_requests").select("id", { count: "exact", head: true }).ilike("email", email)).count;
    const res = await call(demo.POST, { method: "POST", body: body({ website: "http://spam.test" }) });
    expect(res.status).toBe(201);
    const after = (await admin().from("demo_requests").select("id", { count: "exact", head: true }).ilike("email", email)).count;
    expect(after).toBe(before);
  });

  it("allows 3 requests per email per day, then refuses", async () => {
    expect((await call(demo.POST, { method: "POST", body: body() })).status).toBe(201);
    expect((await call(demo.POST, { method: "POST", body: body() })).status).toBe(201);
    const fourth = await call(demo.POST, { method: "POST", body: body() });
    expect(fourth.status).toBe(429);
  });

  it("the browser can no longer insert directly once the policy is dropped", async () => {
    const { error } = await anonClient().from("demo_requests").insert([{ full_name: "x", email: `test-${run}-direct@example.test`, status: "Confirmed" }]);
    expect(error).toBeTruthy();
  });
});
