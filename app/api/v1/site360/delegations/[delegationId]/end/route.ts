import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { idParam, reason } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";
import { site360DbError } from "@/lib/api/site360";

// Part 64a: end a delegation with a reason (left the site, tasks changed, expired). The row and its history stay.
const schema = z.object({ reason });

export const POST = handle(async (req: Request, { params }: { params: Promise<{ delegationId: string }> }) => {
  const ctx = await requireUser(req);
  const id = idParam((await params).delegationId);
  const body = await parseBody(req, schema);
  const { data, error } = await ctx.db.rpc("site360_delegation_end", { p_id: id, p_reason: body.reason });
  if (error) throw site360DbError(error);
  return Response.json(data);
});
