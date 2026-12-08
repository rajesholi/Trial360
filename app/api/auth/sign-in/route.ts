import { z } from "zod";
import { handle, invalidRequest, parseBody } from "@/lib/api/http";
import { endCheckSession, lockedUntil, passwordExpired, passwordMatches, recordAttempt, recordPasswordChange, securityPolicy, serviceAudit } from "@/lib/api/lockout";
import { serviceClient } from "@/lib/api/service";
import { lockedError } from "@/lib/api/signing";

const schema = z.object({
  email: z.string().trim().min(3).max(320),
  password: z.string().min(1).max(200),
  // Only when the password has expired: the replacement, set in the same request.
  new_password: z.string().min(8, "Use at least 8 characters").max(72).optional(),
}).strict();

const WRONG = "The e-mail or password is not correct";

// Part 32e (D140–D142): TMF360 password sign-in through the server, so failed attempts are counted (lockout,
// 21 CFR 11.300(d)) and password age is enforced (11.300(b)). Public. Returns the session tokens; the browser then
// calls setSession and the usual two-factor step follows. One message for unknown e-mail and wrong password.
export const POST = handle(async (req: Request) => {
  const { email, password, new_password } = await parseBody(req, schema);
  const svc = serviceClient();
  const { data: rows, error } = await svc.rpc("auth_user_by_email", { p_email: email });
  if (error) throw new Error(`Sign-in lookup failed: ${error.message}`);
  const account = (rows ?? [])[0] as { user_id: string; email: string; is_sso: boolean } | undefined;
  if (!account) throw invalidRequest(WRONG);
  const user = { id: account.user_id, email: account.email };

  const until = await lockedUntil(user.id);
  if (until) throw lockedError(until);

  const check = await passwordMatches(user.email, password);
  const lock = await recordAttempt(user, "sign_in", check.ok);
  const policy = await securityPolicy(user.id);
  if (!check.ok) {
    await serviceAudit({ userId: user.id, userEmail: user.email, orgId: policy.org_id, action: "Sign-in failed", field: "password" });
    if (lock) throw lockedError(lock);
    throw invalidRequest(WRONG);
  }

  if (!account.is_sso && await passwordExpired(user.id, policy)) {
    if (!new_password) {
      if (check.tokens) await endCheckSession(check.tokens);
      return Response.json({ password_expired: true, max_age_days: policy.password_max_age_days }, { status: 409 });
    }
    if (new_password === password) throw invalidRequest("Choose a password different from the expired one");
    const { error: upd } = await svc.auth.admin.updateUserById(user.id, { password: new_password });
    if (upd) throw invalidRequest(upd.message);
    await recordPasswordChange(user.id, "expired_change");
    await serviceAudit({ userId: user.id, userEmail: user.email, orgId: policy.org_id, action: "Expired password changed at sign-in", field: "password" });
    // The new password signs in; the session made with the old one is ended, never handed out.
    if (check.tokens) await endCheckSession(check.tokens);
    const fresh = await passwordMatches(user.email, new_password);
    if (!fresh.ok || !fresh.tokens) throw new Error("Sign-in with the new password failed");
    return Response.json({ session: fresh.tokens });
  }

  return Response.json({ session: check.tokens });
});
