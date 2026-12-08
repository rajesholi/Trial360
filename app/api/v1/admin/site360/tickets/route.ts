import { allRows, requireAdminConsole, siteOrgs } from "@/lib/api/admin";
import { handle } from "@/lib/api/http";

type TicketRow = {
  id: string; org_id: string | null; site_id: string | null; created_by_email: string | null; title: string | null; description: string | null;
  priority: string | null; status: string | null; replies: string | null; created_at: string; resolved_at: string | null;
};

// Platform admins only (Part 43 F): Site360 support tickets from every site. Replies are lines of text; since Part 43
// the server writes them with its own time (POST …/replies).
export const GET = handle(async (req: Request) => {
  const { db } = await requireAdminConsole(req);
  const [tickets, { sites, label }] = await Promise.all([
    allRows<TicketRow>((f, t) => db.from("site360_support_tickets")
      .select("id,org_id,site_id,created_by_email,title,description,priority,status,replies,created_at,resolved_at")
      .order("created_at", { ascending: false }).order("id").range(f, t)),
    siteOrgs(db),
  ]);
  const siteName = new Map(sites.map((s) => [s.id, s.site_name]));
  return Response.json({
    tickets: tickets.map(({ replies, ...t }) => ({
      ...t, org_name: (t.site_id ? siteName.get(t.site_id) : null) ?? label(t.org_id), earlier_replies: replies, replies: [],
    })),
  });
});
