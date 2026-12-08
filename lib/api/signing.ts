// Part 32e (D143, D144; 21 CFR 11.10(j), 11.100, 11.200(a)(1)): before the first signature of a sign-in session the
// user confirms their user ID (e-mail) and password, and — once per statement version — accepts that their
// electronic signature is the legally binding equivalent of their handwritten signature. Later signatures in the
// same session need the password only (checked by reauthenticate()).
import type { RequestContext } from "./auth";
import { writeAudit } from "./audit";
import { ApiError, invalidRequest } from "./http";
import { endCheckSession, lockedUntil, passwordMatches, recordAttempt } from "./lockout";
import { serviceClient } from "./service";

// v2 (Part 37a): Sign360 signers may never use TMF360, so the statement names the platform. Everyone accepts it once more.
export const ESIGNATURE_STATEMENT = {
  version: "v2",
  text: "I understand that my electronic signature in Trial360 OS (including TMF360 and Sign360) is the legally binding equivalent of my handwritten signature, and that I am accountable for every action I sign.",
} as const;

export type SigningState = { acknowledged: boolean; sessionConfirmed: boolean; statement: typeof ESIGNATURE_STATEMENT };

export const lockedError = (until: string) =>
  new ApiError("locked", `Your account is locked after too many failed password attempts until ${new Date(until).toUTCString()}. An administrator can unlock it sooner.`, { locked_until: until });

export async function signingState(ctx: RequestContext): Promise<SigningState> {
  const svc = serviceClient();
  const [ack, sess] = await Promise.all([
    svc.from("esignature_acknowledgements").select("id").eq("user_id", ctx.user.id).eq("statement_version", ESIGNATURE_STATEMENT.version).maybeSingle(),
    ctx.sessionId ? svc.from("signing_sessions").select("session_id").eq("session_id", ctx.sessionId).eq("user_id", ctx.user.id).maybeSingle() : Promise.resolve({ data: null, error: null }),
  ]);
  if (ack.error || sess.error) throw new Error(`Signing state could not be read: ${(ack.error ?? sess.error)!.message}`);
  return { acknowledged: !!ack.data, sessionConfirmed: !!sess.data, statement: ESIGNATURE_STATEMENT };
}

/** Throws signing_identity_required (428) unless the statement is accepted and this session's identity confirmed. */
export async function requireSigningIdentity(ctx: RequestContext) {
  const s = await signingState(ctx);
  if (!s.acknowledged || !s.sessionConfirmed) {
    throw new ApiError("signing_identity_required", "Confirm your user ID and password before your first signature in this session", {
      acknowledged: s.acknowledged, statement: ESIGNATURE_STATEMENT });
  }
}

/** Verifies user ID + password for this session and records the acknowledgement when it is new. */
export async function confirmSigningIdentity(ctx: RequestContext, email: string, password: string, acknowledge: boolean): Promise<SigningState> {
  if (!ctx.sessionId) throw invalidRequest("This session cannot be used for signing; sign in again");
  const account = { id: ctx.user.id, email: ctx.user.email ?? "" };
  const until = await lockedUntil(account.id);
  if (until) throw lockedError(until);

  const state = await signingState(ctx);
  if (!state.acknowledged && !acknowledge) throw invalidRequest("Accept the electronic signature statement to continue");

  // A wrong user ID counts as a failed attempt like a wrong password (no hint which one was wrong).
  const idOk = email.trim().toLowerCase() === account.email.toLowerCase();
  const check = idOk ? await passwordMatches(account.email, password) : { ok: false as const };
  const lock = await recordAttempt(account, "signing_identity", check.ok);
  if (check.tokens) await endCheckSession(check.tokens);
  if (lock) throw lockedError(lock);
  if (!check.ok) {
    await writeAudit(ctx, { action: "Signing identity check failed", field: "signature" });
    throw invalidRequest("The user ID or password is not correct");
  }

  const svc = serviceClient();
  if (!state.acknowledged) {
    const { error } = await svc.from("esignature_acknowledgements").insert([{ user_id: account.id, org_id: ctx.orgId || null,
      statement_version: ESIGNATURE_STATEMENT.version, statement_text: ESIGNATURE_STATEMENT.text, session_id: ctx.sessionId }]);
    if (error && !/duplicate/i.test(error.message)) throw new Error(`The acknowledgement could not be recorded: ${error.message}`);
    await writeAudit(ctx, { action: "Electronic signature statement accepted", field: "signature", newValue: `${ESIGNATURE_STATEMENT.version}: ${ESIGNATURE_STATEMENT.text}` });
  }
  const { error } = await svc.from("signing_sessions").insert([{ session_id: ctx.sessionId, user_id: account.id }]);
  if (error && !/duplicate/i.test(error.message)) throw new Error(`The signing session could not be recorded: ${error.message}`);
  await writeAudit(ctx, { action: "Signing identity confirmed", field: "signature", newValue: `session ${ctx.sessionId}` });
  return { acknowledged: true, sessionConfirmed: true, statement: ESIGNATURE_STATEMENT };
}
