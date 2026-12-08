import { requireAdminConsole, rows, utc, type OrgRow } from "@/lib/api/admin";
import { handle } from "@/lib/api/http";

// Platform admins only (Part 43 A): headline counts across every organisation, plus the newest organisations.
export const GET = handle(async (req: Request) => {
  const { db } = await requireAdminConsole(req);
  const count = async (q: PromiseLike<{ count: number | null; error: { message: string } | null }>) => {
    const { count: n, error } = await q;
    if (error) throw new Error(error.message);
    return n ?? 0;
  };
  const [orgs, users, studies, documents, openTickets, pendingDemos] = await Promise.all([
    count(db.from("organizations").select("id", { count: "exact", head: true })),
    count(db.from("user_roles").select("id", { count: "exact", head: true })),
    count(db.from("studies").select("id", { count: "exact", head: true })),
    count(db.from("documents").select("id", { count: "exact", head: true }).is("deleted_at", null)),
    count(db.from("support_tickets").select("id", { count: "exact", head: true }).eq("status", "Open")),
    count(db.from("demo_requests").select("id", { count: "exact", head: true }).eq("status", "Pending")),
  ]);
  const recent = rows<OrgRow>(await db.from("organizations").select("id,name,type,country,code,created_at")
    .order("created_at", { ascending: false }).limit(5));
  return Response.json({ counts: { orgs, users, studies, documents, open_tickets: openTickets, pending_demos: pendingDemos }, recent_orgs: recent.map((o) => ({ ...o, created_at: utc(o.created_at) })) });
});
