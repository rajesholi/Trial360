import { z } from "zod";
import { requireSigner } from "@/lib/api/auth";
import { dbError, idParam, reason } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";
import { loadRequest, notifyClosed } from "@/lib/api/sign360";

const schema = z.object({ reason }).strict();

// Part 36a (D176): a signer who has not signed declines, with a reason. Final for the whole request.
export const POST = handle(async (req: Request, { params }: { params: Promise<{ requestId: string }> }) => {
  const ctx = await requireSigner(req);
  const id = idParam((await params).requestId);
  await loadRequest(ctx, id);
  const b = await parseBody(req, schema);
  const { error } = await ctx.db.rpc("sign360_decline", { p_request: id, p_reason: b.reason });
  if (error) throw dbError(error);
  await notifyClosed(id, new URL(req.url).origin);
  return Response.json(await loadRequest(ctx, id));
});
