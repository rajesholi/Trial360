import { z } from "zod";
import { loadTicket, requireAdminConsole, writeAdminAudit } from "@/lib/api/admin";
import { idParam } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";

const schema = z.object({ status: z.enum(["Open", "In progress", "Resolved"]) });

// Platform admins only (Part 43 B): changes any client's ticket status. The database stamps resolved_at;
// the client's audit chain records old → new.
export const POST = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const ctx = await requireAdminConsole(req);
  const ticket = await loadTicket(ctx, idParam((await params).id));
  const { status } = await parseBody(req, schema);
  if (status === ticket.status) return Response.json({ status, changed: false });

  const { error } = await ctx.db.from("support_tickets").update({ status }).eq("id", ticket.id);
  if (error) throw new Error(error.message);
  await writeAdminAudit(ctx, ticket.org_id, {
    action: "Support changed ticket status", field: `support_ticket:${ticket.title ?? ticket.id}`,
    oldValue: ticket.status, newValue: status, studyId: ticket.study_id,
  });
  return Response.json({ status, changed: true });
});
