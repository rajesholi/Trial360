import { z } from "zod";
import { requirePermission, requireUser } from "@/lib/api/auth";
import { idParam, loadStudy } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";
import { rateAnswer } from "@/lib/api/trinity";

type P = { params: Promise<{ studyId: string; chatId: string }> };
const schema = z.object({
  message_index: z.number().int().min(1),
  rating: z.enum(["up", "down"]),
  comment: z.string().trim().max(2000).nullish(),
});

// Thumbs up / down on one answer, kept with the model and prompt version so answer quality can be measured.
export const POST = handle(async (req: Request, { params }: P) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "view_document");
  const { studyId, chatId } = await params;
  const study = await loadStudy(ctx, studyId);
  const body = await parseBody(req, schema);
  return Response.json(await rateAnswer(ctx, study, idParam(chatId), body.message_index, body.rating, body.comment || null));
});
