import { allRows, allRowsIn, requireAdminConsole, siteOrgs } from "@/lib/api/admin";
import { handle } from "@/lib/api/http";

// Platform admins only (Part 43 F): every Site360 site with its study and user counts.
export const GET = handle(async (req: Request) => {
  const { db } = await requireAdminConsole(req);
  const { ids, sites } = await siteOrgs(db);
  const [links, roles] = await Promise.all([
    allRows<{ site_id: string }>((f, t) => db.from("site_studies").select("site_id").order("id").range(f, t)),
    allRowsIn<{ org_id: string }>(ids, (c, f, t) => db.from("user_roles").select("org_id").in("org_id", c).order("id").range(f, t)), // Fix 28: chunks
  ]);
  const studyCount = new Map<string, number>();
  for (const l of links) studyCount.set(l.site_id, (studyCount.get(l.site_id) ?? 0) + 1);
  const userCount = new Map<string, number>();
  for (const r of roles) userCount.set(r.org_id, (userCount.get(r.org_id) ?? 0) + 1);
  return Response.json({
    sites: sites.map((s) => ({ ...s, study_count: studyCount.get(s.id) ?? 0, user_count: userCount.get(s.org_id) ?? 0 })),
  });
});
