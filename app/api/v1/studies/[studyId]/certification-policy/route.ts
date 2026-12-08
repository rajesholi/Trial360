import { z } from "zod";
import { requirePermission, requireUser } from "@/lib/api/auth";
import { dbError, loadStudy, reason } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";

const schema = z.object({ designated_only: z.boolean(), reason }).strict();

// Whether only the study's designated certifiers may certify copies (Part 27, CCP-02). Audited by the database.
export const PUT = handle(async (req: Request, { params }: { params: Promise<{ studyId: string }> }) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "edit_study");
  const study = await loadStudy(ctx, (await params).studyId);
  const body = await parseBody(req, schema);
  const { error } = await ctx.db.rpc("set_certify_designated_only", { p_study: study.id, p_on: body.designated_only, p_reason: body.reason });
  if (error) throw dbError(error);
  return Response.json({ designated_only: body.designated_only });
});
