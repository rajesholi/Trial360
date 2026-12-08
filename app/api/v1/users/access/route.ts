import { requirePermission, requireUser } from "@/lib/api/auth";
import { ALL_STUDY_ROLES } from "@/lib/api/cro";
import { dbError } from "@/lib/api/db";
import { handle } from "@/lib/api/http";

// Part 35 (D165): which studies each organisation user can see, for the Access column of User management.
// "all" for leadership (the all-study roles); otherwise the studies with an active, unexpired membership.
export const GET = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "invite_users");
  const [users, members] = await Promise.all([
    ctx.db.from("user_roles").select("user_id, role").eq("org_id", ctx.orgId),
    ctx.db.from("study_members").select("user_id, study_id, expires_at").eq("org_id", ctx.orgId).eq("is_active", true),
  ]);
  for (const r of [users, members]) if (r.error) throw dbError(r.error);
  const now = new Date().toISOString();
  const studies = new Map<string, Set<string>>();
  for (const m of members.data ?? []) {
    if (m.expires_at && m.expires_at <= now) continue;
    const set = studies.get(m.user_id) ?? new Set<string>();
    set.add(m.study_id);
    studies.set(m.user_id, set);
  }
  return Response.json({
    data: (users.data ?? []).map((u) => ({
      user_id: u.user_id,
      access: ALL_STUDY_ROLES.includes(u.role) ? "all" : [...(studies.get(u.user_id) ?? [])].sort(),
    })),
  });
});
