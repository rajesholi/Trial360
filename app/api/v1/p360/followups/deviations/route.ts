import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { handle, invalidRequest, parseBody } from "@/lib/api/http";
import { p360DbError } from "@/lib/api/p360";

// Site staff: protocol deviations suggested by Participant360 from missed entries (Part 49, D31). GET ?study=<uuid>
// lists the ones waiting for a decision; POST confirms (it becomes an open deviation) or dismisses with a reason.
export const GET = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const study = new URL(req.url).searchParams.get("study");
  if (!study || !z.string().uuid().safeParse(study).success) throw invalidRequest("Invalid study.");
  const { data, error } = await ctx.db.rpc("p360_suggested_deviations", { p_study: study });
  if (error) throw p360DbError(error);
  return Response.json({ deviations: data ?? [] });
});

const schema = z.object({
  deviation_id: z.string().uuid(),
  decision: z.enum(["confirm", "dismiss"]),
  reason: z.string().trim().max(1000).optional(),
});

export const POST = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const body = await parseBody(req, schema);
  const { data, error } = await ctx.db.rpc("site360_review_deviation", {
    p_deviation: body.deviation_id, p_decision: body.decision, p_reason: body.reason ?? null,
  });
  if (error) throw p360DbError(error);
  return Response.json({ ok: true, status: data });
});
