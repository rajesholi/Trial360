import { requireSigner } from "@/lib/api/auth";
import { handle } from "@/lib/api/http";
import { hasPermission } from "@/lib/permissions";
import { serviceClient } from "@/lib/api/service";

// Part 37a: who is using standalone Sign360 — name, organisation (none for external signers) and what they may do.
export const GET = handle(async (req: Request) => {
  const ctx = await requireSigner(req);
  let orgName: string | null = null;
  let name: string | null = (ctx.user.user_metadata?.full_name as string | undefined) ?? null;
  if (ctx.orgId) {
    const [{ data: org }, { data: role }] = await Promise.all([
      serviceClient().from("organizations").select("name").eq("id", ctx.orgId).maybeSingle(),
      ctx.db.from("user_roles").select("full_name").eq("user_id", ctx.user.id).eq("org_id", ctx.orgId).limit(1).maybeSingle(),
    ]);
    orgName = org?.name ?? null;
    name = (role?.full_name || "").trim() || name;
  }
  return Response.json({
    user_id: ctx.user.id, email: ctx.user.email, name: name || ctx.user.email, org_id: ctx.orgId || null, org_name: orgName,
    role: ctx.role || null, can_send: hasPermission(ctx.role, "upload_document"), can_admin: hasPermission(ctx.role, "manage_roles"),
  });
});
