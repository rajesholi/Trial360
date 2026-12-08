import { writeAudit } from "@/lib/api/audit";
import { requirePermission, requireUser } from "@/lib/api/auth";
import { dbError, idParam } from "@/lib/api/db";
import { conflict, handle, notFound } from "@/lib/api/http";
import { sendPasswordResetLink } from "@/lib/api/lockout";

type Params = { params: Promise<{ userId: string }> };

// Part 32e (D145, 21 CFR 11.200(a)(3)): an administrator sends a member of their organisation a link to choose a new
// password. Replaces PUT /users/:id/password, which let the administrator set (and so know) the password.
export const POST = handle(async (req: Request, { params }: Params) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "manage_roles");
  const userId = idParam((await params).userId);
  if (userId === ctx.user.id) throw conflict("Change your own password from your profile");

  // Visible only if the target is in the caller's organisation (RLS).
  const { data: target, error } = await ctx.db.from("user_roles")
    .select("user_id, email").eq("user_id", userId).eq("org_id", ctx.orgId).maybeSingle();
  if (error) throw dbError(error);
  if (!target?.email) throw notFound();

  const emailed = await sendPasswordResetLink(target.email, new URL(req.url).origin, "administrator");
  await writeAudit(ctx, { action: emailed ? "Password reset link sent by administrator" : "Password reset link could not be e-mailed",
    field: "password", newValue: `to ${target.email}` });
  return Response.json({ ok: true, emailed });
});
