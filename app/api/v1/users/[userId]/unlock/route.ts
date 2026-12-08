import { z } from "zod";
import { requirePermission, requireUser } from "@/lib/api/auth";
import { dbError, idParam, reason } from "@/lib/api/db";
import { conflict, handle, notFound, parseBody } from "@/lib/api/http";
import { lockedUntil, unlockAccount } from "@/lib/api/lockout";

const schema = z.object({ reason }).strict();
type Params = { params: Promise<{ userId: string }> };

// Part 32e (D141): an administrator ends a lockout early, with a reason (audited).
export const POST = handle(async (req: Request, { params }: Params) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "manage_roles");
  const userId = idParam((await params).userId);
  const b = await parseBody(req, schema);

  const { data: target, error } = await ctx.db.from("user_roles")
    .select("user_id, email").eq("user_id", userId).eq("org_id", ctx.orgId).maybeSingle();
  if (error) throw dbError(error);
  if (!target?.email) throw notFound();
  if (!(await lockedUntil(userId))) throw conflict("This account is not locked");

  await unlockAccount(ctx, { id: userId, email: target.email }, b.reason);
  return Response.json({ ok: true });
});

// Lock state for the user list.
export const GET = handle(async (req: Request, { params }: Params) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "manage_roles");
  const userId = idParam((await params).userId);
  const { data: target, error } = await ctx.db.from("user_roles").select("user_id").eq("user_id", userId).eq("org_id", ctx.orgId).maybeSingle();
  if (error) throw dbError(error);
  if (!target) throw notFound();
  return Response.json({ locked_until: await lockedUntil(userId) });
});
