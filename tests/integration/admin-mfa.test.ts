// Part 44: platform admins must use two-factor sign-in. The server refuses admin routes without a verified
// authenticator (two_factor: "set_up") or without the code step in this session (two_factor: "enter_code"), and the
// database hides admin-only rows from a session that skipped the code step.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, call, totp, type TestUser } from "./fixtures";
import * as overview from "@/app/api/v1/admin/overview/route";
import * as genToken from "@/app/api/generate-token/route";

const fx = new Fixtures();
let noFactor: TestUser;
let withFactor: TestUser & { totpSecret: string };
let aal1: { db: SupabaseClient; token: string };
let demoId: string;

async function signIn(u: TestUser) {
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await db.auth.signInWithPassword({ email: u.email, password: u.password });
  if (error) throw error;
  return { db, token: data.session!.access_token };
}

beforeAll(async () => {
  noFactor = await fx.user("mfa-admin-nofactor");
  const { error } = await admin().from("admin_users").insert([{ email: noFactor.email, is_active: true }]);
  if (error) throw error;
  withFactor = await fx.platformAdmin(await fx.user("mfa-admin-factor"));
  aal1 = await signIn(withFactor); // a fresh password-only session: the code step not done yet
  const d = await admin().from("demo_requests").insert([{ full_name: `test-${fx.runId}`, email: `test-${fx.runId}-mfa@example.test`, status: "Pending" }]).select("id").single();
  if (d.error) throw d.error;
  demoId = d.data.id;
});

afterAll(async () => {
  await admin().from("admin_users").delete().eq("email", noFactor.email);
  await admin().from("signup_tokens").delete().like("org_name", `test-${fx.runId}%`);
  await admin().from("demo_requests").delete().eq("id", demoId);
  await fx.cleanup();
});

describe("server: admin routes need two-factor sign-in", () => {
  it("an admin without an authenticator is told to set one up", async () => {
    const res = await call(overview.GET, { token: noFactor.token });
    expect(res.status).toBe(403);
    expect(res.body.error.details).toEqual({ two_factor: "set_up" });
  });

  it("an admin who has not entered the code this session is told to enter it", async () => {
    const res = await call(overview.GET, { token: aal1.token });
    expect(res.status).toBe(403);
    expect(res.body.error.details).toEqual({ two_factor: "enter_code" });
    expect((await call(genToken.POST, { token: aal1.token, method: "POST", body: { org_name: `test-${fx.runId}-x` } })).status).toBe(403);
  });

  it("after the code step the same admin gets in", async () => {
    const { data: f } = await aal1.db.auth.mfa.listFactors();
    const factor = f!.totp.find((x) => x.status === "verified")!;
    const { error } = await aal1.db.auth.mfa.challengeAndVerify({ factorId: factor.id, code: totp(withFactor.totpSecret) });
    expect(error).toBeNull();
    const { data: s } = await aal1.db.auth.getSession();
    expect((await call(overview.GET, { token: s.session!.access_token })).status).toBe(200);
  });
});

describe("database: admin-only rows need the code step", () => {
  it("a password-only admin session sees no demo requests; an aal2 one does", async () => {
    const fresh = await signIn(withFactor);
    const before = await fresh.db.from("demo_requests").select("id").eq("id", demoId);
    expect(before.data ?? []).toHaveLength(0);
    const after = await withFactor.db.from("demo_requests").select("id").eq("id", demoId);
    expect(after.data ?? []).toHaveLength(1);
  });

  it("is_platform_admin_mfa() is false at aal1 and true at aal2", async () => {
    const fresh = await signIn(withFactor);
    expect((await fresh.db.rpc("is_platform_admin_mfa")).data).toBe(false);
    expect((await withFactor.db.rpc("is_platform_admin_mfa")).data).toBe(true);
  });
});
