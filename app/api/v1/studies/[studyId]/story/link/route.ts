import { requirePermission, requireUser } from "@/lib/api/auth";
import { loadStudy } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";
import { linkRequirement, linkSchema } from "@/lib/api/storyActions";

type Params = { params: Promise<{ studyId: string }> };

// Part 31 (D125/D126): link a filed document to a story requirement. The document itself does not change.
export const POST = handle(async (req: Request, { params }: Params) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "edit_study");
  const study = await loadStudy(ctx, (await params).studyId);
  const body = await parseBody(req, linkSchema);
  const placeholder_id = await linkRequirement(ctx, study, body);
  return Response.json({ placeholder_id });
});
