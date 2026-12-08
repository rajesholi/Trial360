import { requirePermission, requireUser } from "@/lib/api/auth";
import { loadStudy } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";
import { unlinkRequirement, unlinkSchema } from "@/lib/api/storyActions";

type Params = { params: Promise<{ studyId: string }> };

// Part 31 (D125): close a link with a reason. The audit trail keeps who linked it, who unlinked it and why.
export const POST = handle(async (req: Request, { params }: Params) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "edit_study");
  const study = await loadStudy(ctx, (await params).studyId);
  await unlinkRequirement(ctx, study.id, await parseBody(req, unlinkSchema));
  return Response.json({ ok: true });
});
