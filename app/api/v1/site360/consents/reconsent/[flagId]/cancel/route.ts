import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { idParam, reason } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";
import { site360DbError } from "@/lib/api/site360";

// Part 65b: cancel a re-consent request (for example ticked by mistake), with a reason. The request stays on record.
const schema = z.object({ reason });

export const POST = handle(async (req: Request, { params }: { params: Promise<{ flagId: string }> }) => {
  const ctx = await requireUser(req);
  const id = idParam((await params).flagId);
  const body = await parseBody(req, schema);
  const { error } = await ctx.db.rpc("site360_cancel_reconsent", { p_flag: id, p_reason: body.reason });
  if (error) throw site360DbError(error);
  return Response.json({ ok: true });
});
