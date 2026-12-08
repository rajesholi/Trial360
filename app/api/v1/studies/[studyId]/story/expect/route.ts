import { requirePermission, requireUser } from "@/lib/api/auth";
import { loadStudy } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";
import { expectRequirement, requirementSchema } from "@/lib/api/storyActions";

type Params = { params: Promise<{ studyId: string }> };

// Part 31 (D128): before uploading from the story, make sure the expected artifact exists so the filed
// document fulfils it automatically.
export const POST = handle(async (req: Request, { params }: Params) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "edit_study");
  const study = await loadStudy(ctx, (await params).studyId);
  const placeholder_id = await expectRequirement(ctx, study.id, await parseBody(req, requirementSchema));
  return Response.json({ placeholder_id }, { status: 201 });
});
