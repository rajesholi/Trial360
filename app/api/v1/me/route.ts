import { requireUser } from "@/lib/api/auth";
import { handle } from "@/lib/api/http";
import { PERMISSIONS, hasPermission, type Permission } from "@/lib/permissions";

// The signed-in user's identity, organisation, role and effective permissions.
export const GET = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const permissions = (Object.keys(PERMISSIONS) as Permission[]).filter((p) => hasPermission(ctx.role, p));
  // Part 23 (PLT-05): a training-only user reaches training studies only.
  const { data: role } = await ctx.db.from("user_roles").select("training_only").eq("user_id", ctx.user.id).eq("org_id", ctx.orgId).maybeSingle();
  return Response.json({
    id: ctx.user.id,
    email: ctx.user.email,
    orgId: ctx.orgId,
    role: ctx.role,
    permissions,
    training_only: role?.training_only === true,
  });
});
