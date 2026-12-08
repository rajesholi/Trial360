import { z } from "zod";
import { requirePermission, requireUser } from "@/lib/api/auth";
import { idParam, loadStudy } from "@/lib/api/db";
import { handle, invalidRequest, parseBody } from "@/lib/api/http";
import { loadChat, updateChat } from "@/lib/api/trinity";

type P = { params: Promise<{ studyId: string; chatId: string }> };

export const GET = handle(async (req: Request, { params }: P) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "view_document");
  const { studyId, chatId } = await params;
  const study = await loadStudy(ctx, studyId);
  return Response.json(await loadChat(ctx, study, idParam(chatId)));
});

const patchSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  is_pinned: z.boolean().optional(),
  archived: z.literal(true).optional(),
});

// Rename, pin, or archive (hidden, never deleted).
export const PATCH = handle(async (req: Request, { params }: P) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "view_document");
  const { studyId, chatId } = await params;
  const study = await loadStudy(ctx, studyId);
  const body = await parseBody(req, patchSchema);
  if (body.title === undefined && body.is_pinned === undefined && !body.archived) throw invalidRequest("Nothing to change");
  return Response.json(await updateChat(ctx, study, idParam(chatId), body));
});
