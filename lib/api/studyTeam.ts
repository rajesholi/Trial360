import type { RequestContext } from "@/lib/api/auth";
import { site360DbError } from "@/lib/api/site360";

export type TeamMember = { user_id: string; name: string; role: string | null };

/**
 * Part 69d / 62b: the people a task or monitoring action item can be assigned to: active members of the study team at
 * the caller's organisation who are active users (the database checks the same, site360_task_assignee, D231).
 */
export async function studyTeam(ctx: RequestContext, studyId: string): Promise<TeamMember[]> {
  const [teamR, peopleR] = await Promise.all([
    ctx.db.from("study_members").select("user_id, full_name, email, role, is_active, deactivated_at, expires_at").eq("study_id", studyId).eq("org_id", ctx.orgId),
    ctx.db.from("user_roles").select("user_id, full_name, email, is_active").eq("org_id", ctx.orgId),
  ]);
  for (const r of [teamR, peopleR]) if (r.error) throw site360DbError(r.error);
  const activeUsers = new Map((peopleR.data ?? []).filter((u) => u.is_active !== false).map((u) => [u.user_id as string, u]));
  const now = new Date().toISOString();
  return (teamR.data ?? [])
    .filter((m) => m.is_active !== false && !m.deactivated_at && (!m.expires_at || m.expires_at > now) && activeUsers.has(m.user_id))
    .map((m) => { const u = activeUsers.get(m.user_id)!; return { user_id: m.user_id as string, name: (u.full_name || m.full_name || u.email || m.email || "Team member") as string, role: m.role as string | null }; })
    .sort((a, b) => a.name.localeCompare(b.name));
}
