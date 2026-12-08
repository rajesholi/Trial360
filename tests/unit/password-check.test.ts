// Part 32e: only a definite wrong-credentials answer is a failed attempt; a rate limit or provider error must never
// count towards a lockout.
import { beforeEach, describe, expect, it, vi } from "vitest";

const signIn = vi.fn();
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({ auth: { signInWithPassword: signIn } }) }));
vi.mock("@/lib/api/service", () => ({ serviceClient: () => ({}) }));

const { passwordMatches } = await import("@/lib/api/lockout");
const { ApiError } = await import("@/lib/api/http");

describe("passwordMatches", () => {
  beforeEach(() => signIn.mockReset());

  it("wrong credentials are a failed attempt", async () => {
    signIn.mockResolvedValue({ data: { session: null, user: null }, error: { code: "invalid_credentials", status: 400, message: "Invalid login credentials" } });
    expect(await passwordMatches("a@b.c", "x")).toEqual({ ok: false });
  });

  it("a rate limit throws rate_limited instead of counting", async () => {
    signIn.mockResolvedValue({ data: { session: null, user: null }, error: { code: "over_request_rate_limit", status: 429, message: "Too many" } });
    const e = await passwordMatches("a@b.c", "x").catch((err) => err);
    expect(e).toBeInstanceOf(ApiError);
    expect(e.code).toBe("rate_limited");
  });

  it("any other provider error throws", async () => {
    signIn.mockResolvedValue({ data: { session: null, user: null }, error: { code: "unexpected_failure", status: 500, message: "boom" } });
    await expect(passwordMatches("a@b.c", "x")).rejects.toThrow(/Password check failed/);
  });

  it("the right password returns the user and tokens", async () => {
    signIn.mockResolvedValue({ data: { session: { access_token: "a", refresh_token: "r" }, user: { id: "u1" } }, error: null });
    expect(await passwordMatches("a@b.c", "x")).toEqual({ ok: true, userId: "u1", tokens: { access_token: "a", refresh_token: "r" } });
  });
});
