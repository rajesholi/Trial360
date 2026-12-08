import { z } from "zod";
import { requirePermission, requireUser } from "@/lib/api/auth";
import { dbError, reason } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";
import { listChecklists } from "@/lib/api/readiness";

const schema = z.object({ reason }).strict();

// Installs the four standard templates (D189); names the organisation already has are skipped.
export const POST = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "run_quality_checks");
  const body = await parseBody(req, schema);
  const { data, error } = await ctx.db.rpc("install_standard_readiness_checklists", { p_reason: body.reason });
  if (error) throw dbError(error);
  return Response.json({ added: data, data: await listChecklists(ctx) });
});
