import { z } from "zod";
import { requirePermission, requireUser } from "@/lib/api/auth";
import { dbError, loadStudy } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";
import { listChecks, loadCheck } from "@/lib/api/readiness";

const schema = z.object({ checklist_id: z.string().uuid(), title: z.string().trim().max(160).optional() }).strict();

// The study's readiness checks (HLT-07), newest first, with how many items are answered.
export const GET = handle(async (req: Request, { params }: { params: Promise<{ studyId: string }> }) => {
  const ctx = await requireUser(req);
  const study = await loadStudy(ctx, (await params).studyId);
  return Response.json({ data: await listChecks(ctx, study.id) });
});

// Start a check from a template: its current items are copied into the study (D190).
export const POST = handle(async (req: Request, { params }: { params: Promise<{ studyId: string }> }) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "run_quality_checks");
  const study = await loadStudy(ctx, (await params).studyId);
  const body = await parseBody(req, schema);
  const { data, error } = await ctx.db.rpc("start_readiness_check", { p_study_id: study.id, p_checklist_id: body.checklist_id, p_title: body.title ?? null });
  if (error) throw dbError(error);
  return Response.json(await loadCheck(ctx, data as string), { status: 201 });
});
