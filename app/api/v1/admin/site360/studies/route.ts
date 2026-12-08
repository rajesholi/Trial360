import { allRows, allRowsIn, requireAdminConsole, siteOrgs, utc } from "@/lib/api/admin";
import { handle } from "@/lib/api/http";

type StudyRow = { id: string; study_id: string | null; protocol: string | null; phase: string | null; status: string | null; sponsor: string | null; org_id: string; created_at: string };

// Platform admins only (Part 43 F): every study of a Site360 site organisation, with the site it runs at.
export const GET = handle(async (req: Request) => {
  const { db } = await requireAdminConsole(req);
  const { ids, sites, label } = await siteOrgs(db);
  if (!ids.length) return Response.json({ studies: [] });
  const [studies, links] = await Promise.all([
    // Fix 28: ids in chunks; newest first again after merging.
    allRowsIn<StudyRow>(ids, (c, f, t) => db.from("studies").select("id,study_id,protocol,phase,status,sponsor,org_id,created_at")
      .in("org_id", c).order("created_at", { ascending: false }).order("id").range(f, t)).then((r) => r.sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0))),
    allRows<{ site_id: string; study_id: string }>((f, t) => db.from("site_studies").select("site_id,study_id").order("id").range(f, t)),
  ]);
  const siteName = new Map(sites.map((s) => [s.id, s.site_name]));
  const siteOf = new Map(links.map((l) => [l.study_id, siteName.get(l.site_id) ?? null]));
  return Response.json({
    studies: studies.map((s) => ({ ...s, created_at: utc(s.created_at), org_name: siteOf.get(s.id) ?? label(s.org_id) })),
  });
});
