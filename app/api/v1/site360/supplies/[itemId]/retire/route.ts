import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { idParam, reason } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";
import { site360DbError } from "@/lib/api/site360";

// Part 62a (D212): retire an IP item with a reason. It stays listed with its full ledger; nothing more can be recorded.
const schema = z.object({ reason });

export const POST = handle(async (req: Request, { params }: { params: Promise<{ itemId: string }> }) => {
  const ctx = await requireUser(req);
  const itemId = idParam((await params).itemId);
  const body = await parseBody(req, schema);
  const { data, error } = await ctx.db.rpc("site360_ip_retire", { p_item: itemId, p_reason: body.reason });
  if (error) throw site360DbError(error);
  return Response.json(data);
});
