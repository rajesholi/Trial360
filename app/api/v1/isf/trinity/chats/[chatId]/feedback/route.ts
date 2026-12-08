import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { idParam } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";
import { loadIsfScope, rateIsfAnswer } from "@/lib/api/isfTrinity";
import { scopeFields } from "../../../_scope";

type P = { params: Promise<{ chatId: string }> };
const schema = z.object({
  ...scopeFields,
  seq: z.number().int().min(1),
  rating: z.enum(["up", "down"]),
  comment: z.string().trim().max(1000).nullish(),
}).strict();

// Thumbs up / down on one of Trinity's answers (kept for the answer-quality measures, SOP-009).
export const POST = handle(async (req: Request, { params }: P) => {
  const ctx = await requireUser(req);
  const b = await parseBody(req, schema);
  const scope = await loadIsfScope(ctx, b.site_id, b.study_id);
  return Response.json(await rateIsfAnswer(ctx, scope, idParam((await params).chatId), b.seq, b.rating, b.comment || null));
});
