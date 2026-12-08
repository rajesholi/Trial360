import { z } from "zod";
import { requirePermission, requireUser } from "@/lib/api/auth";
import { dbError, reason } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";

const schema = z.object({ reason }).strict();

// Part 33b (D150): installs the medical device document types (mapped to Reference Model artifacts) and the plan items
// for the two device-only artifacts. Types and items that already exist are skipped; audited by the database.
export const POST = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "invite_users");
  requirePermission(ctx, "run_quality_checks");
  const { reason: why } = await parseBody(req, schema);
  const { data, error } = await ctx.db.rpc("install_device_pack", { p_reason: why });
  if (error) throw dbError(error);
  return Response.json(data);
});
