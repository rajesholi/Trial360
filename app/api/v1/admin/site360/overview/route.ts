import { countIn, requireAdminConsole, siteOrgs } from "@/lib/api/admin";
import { handle } from "@/lib/api/http";

// Platform admins only (Part 43 F): Site360 headline counts across every site organisation, and the newest sites.
export const GET = handle(async (req: Request) => {
  const { db } = await requireAdminConsole(req);
  const { ids, sites } = await siteOrgs(db);
  const count = async (q: PromiseLike<{ count: number | null; error: { message: string } | null }>) => {
    const { count: n, error } = await q;
    if (error) throw new Error(error.message);
    return n ?? 0;
  };
  const [users, studies, isfDocs, openTickets, pendingDemos] = await Promise.all([
    // Fix 28: ids in chunks (a long id list made the request fail).
    countIn(ids, (c) => db.from("user_roles").select("id", { count: "exact", head: true }).in("org_id", c)),
    countIn(ids, (c) => db.from("studies").select("id", { count: "exact", head: true }).in("org_id", c)),
    count(db.from("isf_documents").select("id", { count: "exact", head: true })),
    count(db.from("site360_support_tickets").select("id", { count: "exact", head: true }).eq("status", "Open")),
    count(db.from("site360_demo_requests").select("id", { count: "exact", head: true }).eq("status", "Pending")),
  ]);
  return Response.json({
    counts: { sites: sites.length, users, studies, isf_documents: isfDocs, open_tickets: openTickets, pending_demos: pendingDemos },
    recent_sites: sites.slice(0, 5),
  });
});
