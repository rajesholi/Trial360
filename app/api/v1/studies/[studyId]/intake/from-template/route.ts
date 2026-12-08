import { z } from "zod";
import { requirePermission, requireUser } from "@/lib/api/auth";
import { loadStudy } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";
import { addFromTemplate } from "@/lib/api/templates";

const schema = z.object({
  template_id: z.string().uuid(),
  study_country_id: z.string().uuid().nullish(),
  study_site_id: z.string().uuid().nullish(),
}).strict();

// Add from template (Part 23, STG-06): a stamped copy of the template becomes a Document Intake item.
export const POST = handle(async (req: Request, { params }: { params: Promise<{ studyId: string }> }) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "upload_document");
  const study = await loadStudy(ctx, (await params).studyId);
  const body = await parseBody(req, schema);
  const item = await addFromTemplate(ctx, study, body.template_id, { country: body.study_country_id, site: body.study_site_id });
  return Response.json(item, { status: 201 });
});
