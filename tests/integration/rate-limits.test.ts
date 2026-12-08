// OWASP A06: per-user rate limits (rate_events + rate_take). DEV only.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { enforceRateLimit } from "../../lib/api/ratelimit";
import { ApiError } from "../../lib/api/http";
import { Fixtures, admin as serviceClient, anonClient, type TestUser } from "./fixtures";

const fx = new Fixtures();
let user: TestUser;

beforeAll(async () => {
  const org = await fx.org("rl");
  user = await fx.user("rl", { orgId: org, role: "System Administrator" });
});
afterAll(() => fx.cleanup());

describe("rate_take", () => {
  it("allows calls up to the limit, then returns the wait in seconds", async () => {
    const svc = serviceClient();
    const u = randomUUID();
    const take = () => svc.rpc("rate_take", { p_user: u, p_bucket: "test", p_max: 3, p_window_seconds: 600 });
    for (let i = 0; i < 3; i++) expect((await take()).data).toBe(0);
    const over = await take();
    expect(over.data).toBeGreaterThan(0);
    expect(over.data).toBeLessThanOrEqual(600);
  });

  it("counts each user and bucket separately", async () => {
    const svc = serviceClient();
    const u = randomUUID();
    expect((await svc.rpc("rate_take", { p_user: u, p_bucket: "one", p_max: 1, p_window_seconds: 600 })).data).toBe(0);
    expect((await svc.rpc("rate_take", { p_user: u, p_bucket: "two", p_max: 1, p_window_seconds: 600 })).data).toBe(0);
    expect((await svc.rpc("rate_take", { p_user: randomUUID(), p_bucket: "one", p_max: 1, p_window_seconds: 600 })).data).toBe(0);
  });

  it("is atomic: parallel calls never exceed the limit", async () => {
    const svc = serviceClient();
    const u = randomUUID();
    const results = await Promise.all(Array.from({ length: 10 }, () =>
      svc.rpc("rate_take", { p_user: u, p_bucket: "race", p_max: 4, p_window_seconds: 600 })));
    expect(results.filter((r) => r.data === 0)).toHaveLength(4);
  });

  it("rows are append-only, even for the service role", async () => {
    const svc = serviceClient();
    const u = randomUUID();
    await svc.rpc("rate_take", { p_user: u, p_bucket: "ao", p_max: 5, p_window_seconds: 600 });
    const del = await svc.from("rate_events").delete().eq("created_by", u);
    expect(del.error).not.toBeNull();
    const upd = await svc.from("rate_events").update({ bucket: "x" }).eq("created_by", u);
    expect(upd.error).not.toBeNull();
  });

  it("browsers can neither read the table nor call the function", async () => {
    const own = await user.db.from("rate_events").select("id").limit(1);
    expect(own.data ?? []).toHaveLength(0);
    const call = await user.db.rpc("rate_take", { p_user: user.id, p_bucket: "x", p_max: 1000, p_window_seconds: 60 });
    expect(call.error).not.toBeNull();
    const anon = await anonClient().rpc("rate_take", { p_user: user.id, p_bucket: "x", p_max: 1000, p_window_seconds: 60 });
    expect(anon.error).not.toBeNull();
  });
});

describe("enforceRateLimit", () => {
  it("throws rate_limited (429) once the user is over the export limit", async () => {
    const u = randomUUID();
    for (let i = 0; i < 20; i++) await enforceRateLimit(u, "export");
    const err = await enforceRateLimit(u, "export").catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(429);
    expect((err as ApiError).message).toMatch(/Too many export packages/);
  });
});
