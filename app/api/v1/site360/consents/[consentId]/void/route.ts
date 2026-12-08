import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { idParam, reason } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";
import { site360DbError } from "@/lib/api/site360";

// Part 65b: mark a consent record as entered in error (soft delete with a reason; the row and its history stay).
const schema = z.object({ reason });

export const POST = handle(async (req: Request, { params }: { params: Promise<{ consentId: string }> }) => {
  const ctx = await requireUser(req);
  const id = idParam((await params).consentId);
  const body = await parseBody(req, schema);
  const { error } = await ctx.db.rpc("site360_void_consent", { p_consent: id, p_reason: body.reason });
  if (error) throw site360DbError(error);
  return Response.json({ ok: true });
});
