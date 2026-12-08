import { z } from "zod";
import { writeAudit } from "@/lib/api/audit";
import { bearerToken, isRecoverySession, requireSigner } from "@/lib/api/auth";
import { handle, invalidRequest, parseBody } from "@/lib/api/http";
import { endCheckSession, lockedUntil, passwordMatches, recordAttempt, recordPasswordChange } from "@/lib/api/lockout";
import { serviceClient } from "@/lib/api/service";
import { lockedError } from "@/lib/api/signing";

const schema = z.object({
  current_password: z.string().min(1).max(200).optional(),
  new_password: z.string().min(8, "Use at least 8 characters").max(72),
}).strict();

// Part 32e (D142, D145): the user sets their own password, either with the current password or from the recovery
// session opened by a reset link. Recorded for password expiry (11.300(b)); failures count towards lockout.
export const POST = handle(async (req: Request) => {
  // Sign360 signers outside any organisation (Part 37a) change their password here too.
  const ctx = await requireSigner(req);
  const { current_password, new_password } = await parseBody(req, schema);
  const email = ctx.user.email;
  if (!email) throw invalidRequest("Your account has no e-mail address");
  const recovery = isRecoverySession(bearerToken(req)!, ctx.user);

  if (!recovery) {
    if (!current_password) throw invalidRequest("Enter your current password");
    const until = await lockedUntil(ctx.user.id);
    if (until) throw lockedError(until);
    const check = await passwordMatches(email, current_password);
    const lock = await recordAttempt({ id: ctx.user.id, email }, "password_change", check.ok);
    if (check.tokens) await endCheckSession(check.tokens);
    if (!check.ok) {
      await writeAudit(ctx, { action: "Password change failed", field: "password" });
      if (lock) throw lockedError(lock);
      throw invalidRequest("Your current password is not correct");
    }
    if (current_password === new_password) throw invalidRequest("Choose a password different from the current one");
  }

  const { error } = await serviceClient().auth.admin.updateUserById(ctx.user.id, { password: new_password });
  if (error) throw invalidRequest(error.message);
  await recordPasswordChange(ctx.user.id, recovery ? "reset" : "self_service");
  await writeAudit(ctx, { action: recovery ? "Password reset by user" : "Password changed by user", field: "password" });
  return Response.json({ ok: true });
});
