import { requirePermission, requireUser } from "@/lib/api/auth";
import { loadStudy } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";
import { createRequest, createSchema, listRequests } from "@/lib/api/sign360";

type P = { params: Promise<{ studyId: string }> };

// Sign360 inside the TMF360 study workspace (Part 36a): the study's requests the caller may see.
export const GET = handle(async (req: Request, { params }: P) => {
  const ctx = await requireUser(req);
  const study = await loadStudy(ctx, (await params).studyId);
  return Response.json(await listRequests(ctx, { studyId: study.id }));
});

// Creates a request linked to this study; the signed copy goes to the study's Document Intake (D185).
export const POST = handle(async (req: Request, { params }: P) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "upload_document");
  const study = await loadStudy(ctx, (await params).studyId);
  const b = await parseBody(req, createSchema);
  return Response.json(await createRequest(ctx, { ...b, study_id: study.id }, new URL(req.url).origin), { status: 201 });
});
