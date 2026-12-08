import { z } from "zod";
import { requireAdminConsole } from "@/lib/api/admin";
import { idParam } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";

const schema = z.object({
  monthly_limit_usd: z.number().min(0).max(100000),
  reason: z.string().trim().min(3, "Give a reason").max(500),
});

// Platform admins only: an organisation's monthly Trinity AI limit (estimated USD; 0 pauses Trinity's AI). Set by the
// Trial360 team only (owner decision 2026-12-03). It is Trial360's commercial setting, not the client's data, and
// money must not reach the client, so the change is kept in trinity_budget_changes (append-only, server time, platform
// admins only) and the call in admin_access_log, not in the client's audit trail.
export const PUT = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const orgId = idParam((await params).id);
  const ctx = await requireAdminConsole(req, orgId);
  const body = await parseBody(req, schema);

  // One database step: the limit and its history row are saved together or not at all.
  const { error } = await ctx.db.rpc("trinity_set_limit", {
    p_org: orgId, p_limit: body.monthly_limit_usd, p_reason: body.reason, p_by: ctx.user.id, p_by_email: ctx.user.email ?? ctx.user.id,
  });
  if (error) throw new Error(`AI limit not saved: ${error.message}`);
  return Response.json({ org_id: orgId, monthly_limit_usd: body.monthly_limit_usd });
});
