import { requirePermission, requireUser } from "@/lib/api/auth";
import { loadStudy } from "@/lib/api/db";
import { studyCompleteness } from "@/lib/api/health";
import { handle } from "@/lib/api/http";

// Completeness (PLC-06) for the study and per zone, the same figures TMF Health shows, for the Dashboard. Read only;
// it does not re-run the rules (TMF Health does that when opened).
export const GET = handle(async (req: Request, { params }: { params: Promise<{ studyId: string }> }) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "view_document");
  const study = await loadStudy(ctx, (await params).studyId);
  return Response.json(await studyCompleteness(ctx.db, study));
});
