import { requirePermission, requireUser } from "@/lib/api/auth";
import { idParam, loadStudy } from "@/lib/api/db";
import { handle } from "@/lib/api/http";
import { loadRun, withoutModel } from "@/lib/api/trinity";

export const GET = handle(async (req: Request, { params }: { params: Promise<{ studyId: string; runId: string }> }) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "view_document");
  const { studyId, runId } = await params;
  const study = await loadStudy(ctx, studyId);
  // The AI model name is internal to Trial360; the Trinity version (prompt_version) is returned.
  return Response.json(withoutModel(await loadRun(ctx, study, idParam(runId))));
});
