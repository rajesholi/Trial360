import { requirePermission, requireUser } from "@/lib/api/auth";
import { dbError, idParam } from "@/lib/api/db";
import { handle } from "@/lib/api/http";

// Initiate (OVS-04): the database draws the random sample and creates one review task per document,
// shared among the assignees in turn. Audited; runs once per activity.
export const POST = handle(async (req: Request, { params }: { params: Promise<{ activityId: string }> }) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "run_quality_checks");
  const id = idParam((await params).activityId);
  const { data, error } = await ctx.db.rpc("initiate_oversight", { p_activity: id });
  if (error) throw dbError(error);
  return Response.json({ sampled: data });
});
