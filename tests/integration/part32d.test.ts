// Part 32d — release notes with validation impact (D136), public evidence-pack requests (D137), status endpoint (D138).
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as releases from "@/app/api/v1/releases/route";
import * as trustRequest from "@/app/api/trust-request/route";
import * as status from "@/app/api/status/route";
import { Fixtures, admin, call, type TestUser } from "./fixtures";

const fx = new Fixtures();
let orgId: string;
let sysAdmin: TestUser, cra: TestUser, operator: TestUser;
const version = randomBytes(20).toString("hex");

beforeAll(async () => {
  orgId = await fx.org("p32d");
  sysAdmin = await fx.user("p32d-admin", { orgId, role: "System Administrator" });
  cra = await fx.user("p32d-cra", { orgId, role: "CRA" });
  operator = await fx.user("p32d-operator");
  operator = await fx.platformAdmin(operator); // Part 44: admin with two-factor (aal2)
});
afterAll(async () => {
  await admin().from("admin_users").delete().eq("email", operator.email);
  await fx.cleanup();
});

const release = (over: Record<string, unknown> = {}) => ({
  version, title: "Part 32e: Part 11 hardening", summary: "Account lockout, e-signature statement, password expiry.",
  impact: "retest", requirement_ids: ["SIG-01", "PLT-01"], affected_controls: "signatures, access",
  customer_action: "Re-run the signature scenarios.", iq_result: "PASS 150/150", ...over,
});

describe("release notes with validation impact (D136)", () => {
  it("only platform operators record releases, with an IQ result", async () => {
    expect((await call(releases.POST, { token: sysAdmin.token, method: "POST", body: release() })).status).toBe(403);
    expect((await call(releases.POST, { token: operator.token, method: "POST", body: release({ iq_result: "looked fine" }) })).status).toBe(400);
  });

  it("records a re-test release and tells every organisation's administrators, not other users", async () => {
    const r = await call(releases.POST, { token: operator.token, method: "POST", body: release() });
    expect(r.status).toBe(201);
    expect(r.body.notified).toBeGreaterThan(0);
    const { data: notes } = await admin().from("user_notifications").select("user_id, kind, panel").eq("org_id", orgId).eq("kind", "release");
    expect(notes).toEqual([{ user_id: sysAdmin.id, kind: "release", panel: "releases" }]);
    expect((await call(releases.POST, { token: operator.token, method: "POST", body: release() })).status).toBe(409);
  });

  it("every signed-in user reads releases; nobody changes them", async () => {
    const r = await call(releases.GET, { token: cra.token });
    expect(r.status).toBe(200);
    expect(r.body.releases.find((x: { version: string }) => x.version === version)).toMatchObject({ impact: "retest", iq_result: "PASS 150/150" });
    const { error } = await cra.db.from("system_releases").update({ impact: "none" }).eq("version", version);
    expect(error).not.toBeNull();
    const svcUpdate = await admin().from("system_releases").update({ impact: "none" }).eq("version", version);
    expect(svcUpdate.error?.message).toMatch(/append-only|not allowed|cannot/i);
  });
});

describe("evidence-pack requests from /trust (D137)", () => {
  const body = { name: "Quality Lead", email: `qa-${fx.runId}@sponsor.example`, company: `Sponsor ${fx.runId}` };
  const post = (b: unknown, ip: string) => trustRequest.POST(new Request("http://localhost/api/trust-request", {
    method: "POST", body: JSON.stringify(b), headers: { "Content-Type": "application/json", "x-forwarded-for": ip } }));
  const ip = `203.0.113.${Math.floor(Math.random() * 200) + 1}-${fx.runId}`;

  afterAll(async () => { /* trust_requests are append-only; test rows stay, marked by the run id */ });

  it("stores a valid request and refuses incomplete ones and bots", async () => {
    expect((await post(body, ip)).status).toBe(200);
    expect((await post({ ...body, company: "" }, ip)).status).toBe(400);
    expect((await post({ ...body, website: "spam" }, ip)).status).toBe(400);
    const { data } = await admin().from("trust_requests").select("company").eq("email", body.email);
    expect(data).toEqual([{ company: body.company }]);
  });

  it("limits requests per network", async () => {
    expect((await post(body, ip)).status).toBe(200);
    expect((await post(body, ip)).status).toBe(200);
    const r = await post(body, ip);
    expect(r.status).toBe(429);
  });

  it("browsers cannot read the requests", async () => {
    const { data } = await cra.db.from("trust_requests").select("id").eq("email", body.email);
    expect(data ?? []).toEqual([]);
  });
});

describe("status endpoint (D138)", () => {
  it("answers ok without data or version detail", async () => {
    const res = await status.GET();
    expect(res.status).toBe(200);
    const b = await res.json();
    expect(Object.keys(b).sort()).toEqual(["checked_ms", "database", "status"]);
    expect(b).toMatchObject({ status: "ok", database: "ok" });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});
