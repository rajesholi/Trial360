import { z } from "zod";
import { requireAccount } from "@/lib/api/auth";
import { handle, parseBody } from "@/lib/api/http";
import { p360DbError } from "@/lib/api/p360";

const schema = z.object({ skipped: z.boolean().optional() });

// Participant: the first sign-in guide is finished or skipped (Part 57). Recorded once, with the time, in the audit trail.
export const POST = handle(async (req: Request) => {
  const ctx = await requireAccount(req);
  const body = await parseBody(req, schema);
  const { error } = await ctx.db.rpc("p360_guide_done", { p_skipped: body.skipped ?? false });
  if (error) throw p360DbError(error);
  return Response.json({ ok: true });
});
