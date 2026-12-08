import { z } from "zod";
import { requirePermission, requireUser } from "@/lib/api/auth";
import { dbError, loadStudy } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";
import { criteriaSchema } from "@/lib/api/oversight";

const schema = z.object({ criteria: criteriaSchema, sample_percent: z.number().int().min(1).max(100) }).strict();

// "Check targeted artifacts" (OVS-03): how many documents match the criteria and how many the sample takes.
// Nothing is created; only documents the caller can see are counted.
export const POST = handle(async (req: Request, { params }: { params: Promise<{ studyId: string }> }) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "run_quality_checks");
  const study = await loadStudy(ctx, (await params).studyId);
  const body = await parseBody(req, schema);
  const { data, error } = await ctx.db.rpc("oversight_preview", { p_study: study.id, p_criteria: body.criteria, p_percent: body.sample_percent });
  if (error) throw dbError(error);
  return Response.json(data);
});
