import { requirePermission, requireUser } from "@/lib/api/auth";
import { handle } from "@/lib/api/http";
import { aiAllowance } from "@/lib/api/trinity";

// Whether Trinity can still answer this month: { status: "ok" | "low" | "used_up" }. No money: AI cost and limits are
// internal to Trial360 and set by the Trial360 team in the admin console (PUT /api/v1/admin/orgs/:id/ai-limit).
export const GET = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "view_document");
  return Response.json({ status: await aiAllowance(ctx, ctx.orgId) });
});
