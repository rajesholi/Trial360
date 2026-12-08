// Part 32e — Part 11 hardening: e-signature statement and identity at the first signature of a session
// (11.10(j), 11.100, 11.200(a)(1)), account lockout (11.300(d)), password expiry (11.300(b)), password reset without
// administrators knowing passwords (11.200(a)(3)).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as signIn from "@/app/api/auth/sign-in/route";
import * as forgot from "@/app/api/auth/password-reset/route";
import * as signing from "@/app/api/v1/me/signing/route";
import * as myPassword from "@/app/api/v1/me/password/route";
import * as unlock from "@/app/api/v1/users/[userId]/unlock/route";
import { requireUser } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/http";
import { reauthenticate } from "@/lib/api/qc";
import { Fixtures, admin, anonClient, apiRequest, call, type TestUser } from "./fixtures";

const fx = new Fixtures();
let orgId: string;
let adminU: TestUser;

const ctxOf = (token: string) => requireUser(apiRequest("/api/v1/test", { token }));
const errorCode = async (p: Promise<unknown>) => {
  try { await p; return "ok"; } catch (e) { return e instanceof ApiError ? e.code : String(e); }
};
const signInAs = (email: string, password: string, new_password?: string) =>
  call(signIn.POST, { method: "POST", body: { email, password, ...(new_password ? { new_password } : {}) } });

beforeAll(async () => {
  orgId = await fx.org("p32e");
  adminU = await fx.user("p32e-admin", { orgId, role: "System Administrator" });
  const { error } = await admin().from("org_security_settings").insert([{ org_id: orgId, max_failed_attempts: 3, lockout_minutes: 15, change_reason: "Part 32e test" }]);
  if (error) throw error;
});
afterAll(async () => {
  await fx.cleanup();
});

describe("e-signature statement and identity at the first signature of a session (G1, G2)", () => {
  let u: TestUser;
  beforeAll(async () => { u = await fx.user("p32e-signer", { orgId, role: "TMF Lead", signingReady: false }); });

  it("a signature is refused with signing_identity_required before any password check", async () => {
    const ctx = await ctxOf(u.token);
    expect(await errorCode(reauthenticate(ctx, u.password, "qc_decision", null))).toBe("signing_identity_required");
    const { count } = await admin().from("auth_attempts").select("id", { count: "exact", head: true }).eq("user_id", u.id);
    expect(count).toBe(0);
    const s = await call(signing.GET, { token: u.token });
    expect(s.body).toMatchObject({ acknowledged: false, sessionConfirmed: false, statement: { version: "v2" } });
  });

  it("needs the statement accepted and the right user ID", async () => {
    expect((await call(signing.POST, { token: u.token, method: "POST", body: { email: u.email, password: u.password } })).status).toBe(400);
    const wrongId = await call(signing.POST, { token: u.token, method: "POST", body: { email: adminU.email, password: u.password, acknowledge: true } });
    expect(wrongId.status).toBe(400);
    expect(wrongId.body.error.message).toBe("The user ID or password is not correct");
  });

  it("confirms the session, records the acceptance and audits both; the signature then works", async () => {
    const r = await call(signing.POST, { token: u.token, method: "POST", body: { email: u.email.toUpperCase(), password: u.password, acknowledge: true } });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ acknowledged: true, sessionConfirmed: true });
    const { data: ack } = await admin().from("esignature_acknowledgements").select("statement_version, statement_text").eq("user_id", u.id);
    expect(ack).toHaveLength(1);
    expect(ack![0].statement_text).toContain("legally binding equivalent of my handwritten signature");
    const { data: audit } = await admin().from("audit_trail").select("action").eq("user_id", u.id).in("action", ["Electronic signature statement accepted", "Signing identity confirmed"]);
    expect(audit).toHaveLength(2);
    const proof = await reauthenticate(await ctxOf(u.token), u.password, "qc_decision", null);
    expect(proof).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("a new sign-in is a new session: identity again, statement not again", async () => {
    const db = anonClient();
    const { data } = await db.auth.signInWithPassword({ email: u.email, password: u.password });
    const token = data.session!.access_token;
    expect(await errorCode(reauthenticate(await ctxOf(token), u.password, "qc_decision", null))).toBe("signing_identity_required");
    expect((await call(signing.GET, { token })).body).toMatchObject({ acknowledged: true, sessionConfirmed: false });
    expect((await call(signing.POST, { token, method: "POST", body: { email: u.email, password: u.password } })).status).toBe(200);
    const { count } = await admin().from("esignature_acknowledgements").select("id", { count: "exact", head: true }).eq("user_id", u.id);
    expect(count).toBe(1);
  });
});

describe("account lockout (G3)", () => {
  let u: TestUser;
  beforeAll(async () => { u = await fx.user("p32e-lock", { orgId, role: "CRA" }); });

  it("unknown e-mail and wrong password get the same answer", async () => {
    const a = await signInAs(`nobody-${fx.runId}@example.test`, "x");
    const b = await signInAs(u.email, "wrong-1");
    expect(a.status).toBe(400);
    expect(a.body.error.message).toBe(b.body.error.message);
  });

  it("locks at the organisation's limit (sign-in and signature failures both count) and tells administrators", async () => {
    expect((await signInAs(u.email, "wrong-2")).status).toBe(400);
    // Third failure, at signing: locks.
    expect(await errorCode(reauthenticate(await ctxOf(u.token), "wrong-3", "qc_decision", null))).toBe("locked");
    const { data: ev } = await admin().from("account_lock_events").select("event, failures, org_id").eq("user_id", u.id);
    expect(ev).toEqual([{ event: "locked", failures: 3, org_id: orgId }]);
    const { data: notes } = await admin().from("user_notifications").select("user_id, kind").eq("kind", "account_locked").eq("org_id", orgId);
    expect(notes).toEqual([{ user_id: adminU.id, kind: "account_locked" }]);
    const { data: audit } = await admin().from("audit_trail").select("action").eq("user_id", u.id).eq("action", "Account locked");
    expect(audit).toHaveLength(1);
  });

  it("a locked account cannot sign in, not even directly against the authentication service", async () => {
    const r = await signInAs(u.email, u.password);
    expect(r.status).toBe(423);
    expect(r.body.error.details.locked_until).toBeTruthy();
    const { error } = await anonClient().auth.signInWithPassword({ email: u.email, password: u.password });
    expect(error).not.toBeNull();
  });

  it("an administrator unlocks early with a reason; the count starts again", async () => {
    expect((await call(unlock.GET, { token: adminU.token, params: { userId: u.id } })).body.locked_until).toBeTruthy();
    expect((await call(unlock.POST, { token: adminU.token, method: "POST", params: { userId: u.id }, body: {} })).status).toBe(400);
    const r = await call(unlock.POST, { token: adminU.token, method: "POST", params: { userId: u.id }, body: { reason: "User confirmed by phone" } });
    expect(r.status).toBe(200);
    const ok = await signInAs(u.email, u.password);
    expect(ok.status).toBe(200);
    expect(ok.body.session.access_token).toBeTruthy();
    expect((await signInAs(u.email, "wrong-again")).status).toBe(400);   // one failure, not locked again
    expect((await call(unlock.POST, { token: adminU.token, method: "POST", params: { userId: u.id }, body: { reason: "again" } })).status).toBe(409);
  });

  it("only administrators of the user's organisation can unlock", async () => {
    expect((await call(unlock.POST, { token: u.token, method: "POST", params: { userId: adminU.id }, body: { reason: "x y z" } })).status).toBe(403);
  });
});

describe("password expiry (G4) and changes by the user", () => {
  let u: TestUser;
  beforeAll(async () => {
    u = await fx.user("p32e-expiry", { orgId, role: "CRA" });
    await admin().from("org_security_settings").update({ password_max_age_days: 30, change_reason: "expiry test" }).eq("org_id", orgId);
    // The password was last set 40 days ago.
    const { error } = await admin().from("user_password_changes").insert([{ user_id: u.id, method: "invitation", changed_at: new Date(Date.now() - 40 * 86_400_000).toISOString() }]);
    if (error) throw error;
  });
  afterAll(async () => {
    await admin().from("org_security_settings").update({ password_max_age_days: null, change_reason: "expiry test done" }).eq("org_id", orgId);
  });

  it("an expired password must be replaced at sign-in, in the same request", async () => {
    const r = await signInAs(u.email, u.password);
    expect(r.status).toBe(409);
    expect(r.body).toEqual({ password_expired: true, max_age_days: 30 });
    expect((await signInAs(u.email, u.password, u.password)).status).toBe(400);   // must differ
    const next = "Fresh-Pass-32e-1";
    const ok = await signInAs(u.email, u.password, next);
    expect(ok.status).toBe(200);
    expect(ok.body.session.access_token).toBeTruthy();
    const { data } = await admin().from("user_password_changes").select("method").eq("user_id", u.id).eq("method", "expired_change");
    expect(data).toHaveLength(1);
    expect((await signInAs(u.email, next)).status).toBe(200);
    u.password = next;
  });

  it("changing one's own password needs the current one and is recorded", async () => {
    const { data } = await anonClient().auth.signInWithPassword({ email: u.email, password: u.password });
    const token = data.session!.access_token;
    expect((await call(myPassword.POST, { token, method: "POST", body: { new_password: "Another-Pass-32e" } })).status).toBe(400);
    expect((await call(myPassword.POST, { token, method: "POST", body: { current_password: "nope", new_password: "Another-Pass-32e" } })).status).toBe(400);
    expect((await call(myPassword.POST, { token, method: "POST", body: { current_password: u.password, new_password: "Another-Pass-32e" } })).status).toBe(200);
    const { data: rows } = await admin().from("user_password_changes").select("method").eq("user_id", u.id).eq("method", "self_service");
    expect(rows).toHaveLength(1);
  });

  it("a session opened by a real reset link sets a new password without the current one (recorded as reset)", async () => {
    const { data: link, error } = await admin().auth.admin.generateLink({ type: "recovery", email: u.email, options: { redirectTo: "https://www.trial360os.com/platform/reset-password" } });
    if (error) throw error;
    const res = await fetch(link.properties.action_link, { redirect: "manual" });
    const token = /access_token=([^&]+)/.exec(res.headers.get("location") ?? "")?.[1];
    expect(token).toBeTruthy();
    expect((await call(myPassword.POST, { token: token!, method: "POST", body: { new_password: "Reset-Pass-32e-x" } })).status).toBe(200);
    const { data: rows } = await admin().from("user_password_changes").select("method").eq("user_id", u.id).eq("method", "reset");
    expect(rows).toHaveLength(1);
    // An ordinary sign-in made after the reset link was sent still needs the current password.
    const { data } = await anonClient().auth.signInWithPassword({ email: u.email, password: "Reset-Pass-32e-x" });
    expect((await call(myPassword.POST, { token: data.session!.access_token, method: "POST", body: { new_password: "Reset-Pass-32e-y" } })).status).toBe(400);
    u.password = "Reset-Pass-32e-x";
  });

  it("'Forgot password' answers the same for known and unknown addresses", async () => {
    const known = await call(forgot.POST, { method: "POST", body: { email: u.email } });
    const unknown = await call(forgot.POST, { method: "POST", body: { email: `nobody-${fx.runId}@example.test` } });
    expect(known).toEqual(unknown);
    expect(known.status).toBe(200);
  });
});
