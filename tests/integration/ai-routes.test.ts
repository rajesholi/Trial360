// Part 1e: AI and export routes must not be usable without a login (cost abuse, data exposure).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, apiRequest, type TestUser } from "./fixtures";

// The routes create Anthropic clients at import; no real calls are made in these tests.
process.env.ANTHROPIC_API_KEY ||= "test-placeholder";

// The legacy Trinity and vault routes were removed in Part 42c (Trinity now runs under /api/v1).
const ROUTES = ["chat", "classify", "export/excel", "export/pdf", "export/word"];
const fx = new Fixtures();
let user: TestUser;

beforeAll(async () => {
  const org = await fx.org("ai");
  user = await fx.user("ai-user", { orgId: org, role: "CRA" });
});
afterAll(() => fx.cleanup());

const post = (path: string, body: unknown, token?: string) =>
  apiRequest(path, { method: "POST", token, body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });

describe("guarded routes", () => {
  it.each(ROUTES)("/api/%s refuses anonymous and invalid sessions", async (route) => {
    const { POST } = await import(`@/app/api/${route}/route`);
    expect((await POST(post(`/api/${route}`, {}))).status).toBe(401);
    expect((await POST(post(`/api/${route}`, {}, "not-a-real-token"))).status).toBe(401);
  });

  it("a signed-in user gets past the guard (export builds a file without calling AI)", async () => {
    const { POST } = await import("@/app/api/export/excel/route");
    const res = await POST(post("/api/export/excel", { docs: [], study: { study_id: "X" }, donePct: 0, ri: 0, missing: [], pending: [] }, user.token) as never);
    expect(res.status).not.toBe(401);
  });
});
