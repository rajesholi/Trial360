import { requirePermission, requireUser } from "@/lib/api/auth";
import { ALL_STUDY_ROLES } from "@/lib/api/cro";
import { dbError, loadStudy } from "@/lib/api/db";
import { handle } from "@/lib/api/http";

// The study team with each member's site access (Part 25, USR-06). Roles that see every study are listed separately:
// site access does not apply to them.
export const GET = handle(async (req: Request, { params }: { params: Promise<{ studyId: string }> }) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "invite_users");
  const study = await loadStudy(ctx, (await params).studyId);
  const { data, error } = await ctx.db.from("study_members")
    .select("id, user_id, email, full_name, role, site_ids, expires_at, is_active, party:parties(name)")
    .eq("org_id", study.org_id).eq("study_id", study.study_id).eq("is_active", true).order("email");
  if (error) throw dbError(error);
  const now = new Date().toISOString();
  const active = (data ?? []).filter((m) => !m.expires_at || m.expires_at > now);
  return Response.json({
    data: active.map((m) => ({ ...m, site_ids: m.site_ids ?? [], all_studies_role: ALL_STUDY_ROLES.includes(m.role) })),
  });
});
