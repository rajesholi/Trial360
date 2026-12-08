import { allRows, requireAdminConsole, utc, type OrgRow } from "@/lib/api/admin";
import { handle } from "@/lib/api/http";

// Platform admins only (Part 43 A): every organisation with its user and study counts.
export const GET = handle(async (req: Request) => {
  const { db } = await requireAdminConsole(req);
  const [orgs, roles, studies] = await Promise.all([
    allRows<OrgRow>((f, t) => db.from("organizations").select("id,name,type,country,code,created_at")
      .order("created_at", { ascending: false }).order("id").range(f, t)),
    allRows<{ org_id: string | null }>((f, t) => db.from("user_roles").select("org_id").order("id").range(f, t)),
    allRows<{ org_id: string | null }>((f, t) => db.from("studies").select("org_id").order("id").range(f, t)),
  ]);
  const tally = (list: { org_id: string | null }[]) => {
    const m = new Map<string, number>();
    for (const r of list) if (r.org_id) m.set(r.org_id, (m.get(r.org_id) ?? 0) + 1);
    return m;
  };
  const users = tally(roles);
  const studyCount = tally(studies);
  return Response.json({
    orgs: orgs.map((o) => ({ ...o, created_at: utc(o.created_at), user_count: users.get(o.id) ?? 0, study_count: studyCount.get(o.id) ?? 0 })),
  });
});
