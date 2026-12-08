import { allRows, orgNames, requireAdminConsole } from "@/lib/api/admin";
import { handle } from "@/lib/api/http";

type TicketRow = {
  id: string; org_id: string | null; created_by_email: string | null; title: string | null; description: string | null;
  priority: string | null; status: string | null; replies: string | null; created_at: string; resolved_at: string | null; study_id: string | null;
};
type ReplyRow = { id: string; ticket_id: string; author_email: string; is_staff: boolean; body: string; created_at: string };

// Platform admins only (Part 43): support tickets from every organisation, each with its reply rows (Step B) and the
// read-only text of replies made before Part 43 (earlier_replies).
export const GET = handle(async (req: Request) => {
  const { db } = await requireAdminConsole(req);
  const [tickets, replies, names] = await Promise.all([
    allRows<TicketRow>((f, t) => db.from("support_tickets")
      .select("id,org_id,created_by_email,title,description,priority,status,replies,created_at,resolved_at,study_id")
      .order("created_at", { ascending: false }).order("id").range(f, t)),
    allRows<ReplyRow>((f, t) => db.from("support_ticket_replies").select("id,ticket_id,author_email,is_staff,body,created_at")
      .order("created_at").order("id").range(f, t)),
    orgNames(db),
  ]);
  const byTicket = new Map<string, ReplyRow[]>();
  for (const r of replies) byTicket.set(r.ticket_id, [...(byTicket.get(r.ticket_id) ?? []), r]);
  return Response.json({
    tickets: tickets.map(({ replies: earlier, ...t }) => ({
      ...t,
      org_name: t.org_id ? names.get(t.org_id) ?? null : null,
      earlier_replies: earlier,
      replies: byTicket.get(t.id) ?? [],
    })),
  });
});
