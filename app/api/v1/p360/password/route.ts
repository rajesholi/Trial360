import { z } from "zod";
import { bearerToken, isRecoverySession, requireAccount } from "@/lib/api/auth";
import { forbidden, handle, invalidRequest, notFound, parseBody } from "@/lib/api/http";
import { passwordProblem } from "@/lib/api/p360";
import { serviceClient } from "@/lib/api/service";

const schema = z.object({
  new_password: z.string().min(1).max(72),
  language: z.enum(["en", "es"]).optional(),
}).strict();

// Participant: set a new password from the session opened by a "Forgot password" link (Part 45). Staff use
// /api/v1/me/password. The change is written to the Participant360 audit trail.
export const POST = handle(async (req: Request) => {
  const ctx = await requireAccount(req);
  const { new_password, language } = await parseBody(req, schema);
  if (!isRecoverySession(bearerToken(req)!, ctx.user)) {
    throw forbidden("Open the link from your password reset email to choose a new password.");
  }
  const { data: me, error: meErr } = await ctx.db.rpc("p360_me");
  if (meErr) throw new Error(`Participant lookup failed: ${meErr.message}`);
  const participantId = (me as { id?: string } | null)?.id;
  if (!participantId) throw notFound("No participant account is linked to this login. Contact your study team.");

  const problem = passwordProblem(new_password, language ?? "en");
  if (problem) throw invalidRequest(problem);

  const svc = serviceClient();
  const { error } = await svc.auth.admin.updateUserById(ctx.user.id, { password: new_password });
  if (error) throw invalidRequest(error.message);
  const { error: logErr } = await svc.rpc("p360_log", {
    p_participant: participantId, p_action: "Password reset", p_actor_type: "participant",
    p_detail: {}, p_actor_id: ctx.user.id, p_actor_email: ctx.user.email ?? null,
  });
  if (logErr) throw new Error(`Audit entry failed: ${logErr.message}`);
  return Response.json({ ok: true });
});
