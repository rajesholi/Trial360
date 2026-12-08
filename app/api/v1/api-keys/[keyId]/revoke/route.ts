import { z } from "zod";
import { requirePermission, requireUser } from "@/lib/api/auth";
import { dbError, idParam, reason } from "@/lib/api/db";
import { handle, notFound, parseBody } from "@/lib/api/http";

const schema = z.object({ reason }).strict();

// Revokes a key at once and for good; the time and the administrator are stamped by the database (audited).
export const POST = handle(async (req: Request, { params }: { params: Promise<{ keyId: string }> }) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "manage_roles");
  const id = idParam((await params).keyId);
  const body = await parseBody(req, schema);
  const { data, error } = await ctx.db.from("api_keys")
    .update({ revoked_at: new Date().toISOString(), revoke_reason: body.reason, change_reason: body.reason })
    .eq("id", id).select("id, name, key_prefix, revoked_at, revoke_reason").maybeSingle();
  if (error) throw dbError(error);
  if (!data) throw notFound();
  return Response.json(data);
});
