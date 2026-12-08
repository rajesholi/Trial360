import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { idParam } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";
import { site360DbError } from "@/lib/api/site360";

// Part 68a: discard a draft with a reason. The row stays (soft, Rule 9) with the reason in the audit trail.
const schema = z.object({ reason: z.string().trim().min(3, "Give a reason of at least 3 characters").max(500) }).strict();

export const POST = handle(async (req: Request, { params }: { params: Promise<{ versionId: string }> }) => {
  const ctx = await requireUser(req);
  const id = idParam((await params).versionId);
  const { reason } = await parseBody(req, schema);
  const { data, error } = await ctx.db.rpc("site360_vp_discard_draft", { p_version: id, p_reason: reason });
  if (error) throw site360DbError(error);
  return Response.json(data);
});
