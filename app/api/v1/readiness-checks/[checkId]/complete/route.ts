import { z } from "zod";
import { requirePermission, requireUser } from "@/lib/api/auth";
import { dbError, reason } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";
import { loadCheck } from "@/lib/api/readiness";

const schema = z.object({ reason }).strict();

// Complete a check once every item is answered; it becomes read-only evidence of the review (D191).
export const POST = handle(async (req: Request, { params }: { params: Promise<{ checkId: string }> }) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "run_quality_checks");
  const check = await loadCheck(ctx, (await params).checkId);
  const body = await parseBody(req, schema);
  const { error } = await ctx.db.rpc("complete_readiness_check", { p_check_id: check.id, p_reason: body.reason });
  if (error) throw dbError(error);
  return Response.json(await loadCheck(ctx, check.id));
});
