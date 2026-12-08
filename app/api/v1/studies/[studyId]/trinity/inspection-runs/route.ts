import { requirePermission, requireUser } from "@/lib/api/auth";
import { loadStudy } from "@/lib/api/db";
import { handle } from "@/lib/api/http";
import { listRuns, runInspection } from "@/lib/api/trinity";

// One large model call checks every question.
export const maxDuration = 300;

type P = { params: Promise<{ studyId: string }> };

// Inspection simulations (Part 42b, D202): each run is stored permanently with its inputs, model and verdicts.
export const GET = handle(async (req: Request, { params }: P) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "view_document");
  const study = await loadStudy(ctx, (await params).studyId);
  return Response.json({ data: await listRuns(ctx, study) });
});

export const POST = handle(async (req: Request, { params }: P) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "run_quality_checks");
  const study = await loadStudy(ctx, (await params).studyId);
  return Response.json(await runInspection(ctx, study), { status: 201 });
});
