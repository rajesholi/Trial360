import { z } from "zod";
import { requirePermission, requireUser } from "@/lib/api/auth";
import { dbError, idParam, reason } from "@/lib/api/db";
import { handle, notFound, parseBody } from "@/lib/api/http";

const schema = z.object({ reason }).strict();

// Removes a designated certifier (kept as history; the time and the person are stamped by the database).
export const POST = handle(async (req: Request, { params }: { params: Promise<{ certifierId: string }> }) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "edit_study");
  const id = idParam((await params).certifierId);
  const body = await parseBody(req, schema);
  const { data, error } = await ctx.db.from("study_certifiers").update({ removed_at: new Date().toISOString(), change_reason: body.reason })
    .eq("id", id).is("removed_at", null).select("id").maybeSingle();
  if (error) throw dbError(error);
  if (!data) throw notFound();
  return Response.json(data);
});
