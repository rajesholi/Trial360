import { z } from "zod";
import { requirePermission, requireUser } from "@/lib/api/auth";
import { dbError, idParam, reason } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";

const schema = z.object({ training_only: z.boolean(), reason }).strict();

// Training environment (Part 23, PLT-05): a training-only user reaches training studies only.
// Administrators set it for other users, with a reason; the database audits the change.
export const PUT = handle(async (req: Request, { params }: { params: Promise<{ userId: string }> }) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "invite_users");
  const userId = idParam((await params).userId);
  const body = await parseBody(req, schema);
  const { error } = await ctx.db.rpc("set_user_training", { p_user: userId, p_training: body.training_only, p_reason: body.reason });
  if (error) throw dbError(error);
  return Response.json({ user_id: userId, training_only: body.training_only });
});
