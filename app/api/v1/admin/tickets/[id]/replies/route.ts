import { z } from "zod";
import { loadTicket, requireAdminConsole, writeAdminAudit } from "@/lib/api/admin";
import { idParam } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";

const schema = z.object({ body: z.string().trim().min(1, "Write a reply").max(5000) });

// Platform admins only (Part 43 B): a staff reply on any client's ticket. The reply is its own row (server time);
// an Open ticket moves to In progress; the client's audit chain records it.
export const POST = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const ctx = await requireAdminConsole(req);
  const ticket = await loadTicket(ctx, idParam((await params).id));
  const { body } = await parseBody(req, schema);

  const { data: reply, error } = await ctx.db.from("support_ticket_replies").insert([{
    ticket_id: ticket.id, org_id: ticket.org_id, author_id: ctx.user.id, author_email: ctx.user.email ?? ctx.user.id, is_staff: true, body,
  }]).select("id,ticket_id,author_email,is_staff,body,created_at").single();
  if (error) throw new Error(error.message);

  let status = ticket.status;
  if (ticket.status === "Open") {
    const upd = await ctx.db.from("support_tickets").update({ status: "In progress" }).eq("id", ticket.id);
    if (upd.error) throw new Error(upd.error.message);
    status = "In progress";
  }
  await writeAdminAudit(ctx, ticket.org_id, {
    action: "Support replied to ticket", field: `support_ticket:${ticket.title ?? ticket.id}`,
    oldValue: ticket.status, newValue: body.slice(0, 1000), studyId: ticket.study_id,
  });
  return Response.json({ reply, status }, { status: 201 });
});
