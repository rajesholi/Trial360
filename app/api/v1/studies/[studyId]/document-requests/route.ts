import { z } from "zod";
import { requirePermission, requireUser } from "@/lib/api/auth";
import { loadStudy } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";
import { MAX_ITEMS, createRequest, listRequests } from "@/lib/api/documentRequests";

// Part 63b: requests for missing documents (docs/part63-plan.md). GET lists the study's requests (optionally for one
// expected record); POST sends one to a person in the organisation directory by email.
export const GET = handle(async (req: Request, { params }: { params: Promise<{ studyId: string }> }) => {
  const ctx = await requireUser(req);
  const study = await loadStudy(ctx, (await params).studyId);
  const ph = new URL(req.url).searchParams.get("placeholder_id");
  const placeholderId = ph ? z.string().uuid().parse(ph) : null;
  return Response.json({ data: await listRequests(ctx, study, placeholderId) });
});

const schema = z.object({
  placeholder_ids: z.array(z.string().uuid()).min(1).max(MAX_ITEMS),
  person_id: z.string().uuid(),
  message: z.string().trim().max(4000).optional().nullable(),
}).strict();

export const POST = handle(async (req: Request, { params }: { params: Promise<{ studyId: string }> }) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "edit_study");
  const study = await loadStudy(ctx, (await params).studyId);
  const body = await parseBody(req, schema);
  return Response.json(await createRequest(ctx, study, body), { status: 201 });
});
