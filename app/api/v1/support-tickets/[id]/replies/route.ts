import { z } from "zod";
import { requireUser, type RequestContext } from "@/lib/api/auth";
import { dbError, idParam } from "@/lib/api/db";
import { handle, notFound, parseBody } from "@/lib/api/http";

const MANAGERS = ["System Administrator", "Sponsor Admin", "TMF Lead"];
const schema = z.object({ body: z.string().trim().min(1, "Write a reply").max(5000) });

// Part 43 B: a client's own support ticket conversation. Everything runs as the user (RLS: own organisation).
// Managers see every ticket of the organisation; anyone else only the tickets they raised (as the Support panel shows).
async function loadOwnTicket(ctx: RequestContext, id: string) {
  const { data, error } = await ctx.db.from("support_tickets").select("id,org_id,created_by,replies").eq("id", id).maybeSingle();
  if (error) throw dbError(error);
  if (!data || (data.created_by !== ctx.user.id && !MANAGERS.includes(ctx.role))) throw notFound("Ticket not found");
  return data;
}

export const GET = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const ctx = await requireUser(req);
  const ticket = await loadOwnTicket(ctx, idParam((await params).id));
  const { data, error } = await ctx.db.from("support_ticket_replies").select("id,author_email,is_staff,body,created_at")
    .eq("ticket_id", ticket.id).order("created_at");
  if (error) throw dbError(error);
  return Response.json({ replies: data ?? [], earlier_replies: ticket.replies ?? null });
});

export const POST = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const ctx = await requireUser(req);
  const ticket = await loadOwnTicket(ctx, idParam((await params).id));
  const { body } = await parseBody(req, schema);
  const { data, error } = await ctx.db.from("support_ticket_replies").insert([{
    ticket_id: ticket.id, org_id: ticket.org_id, author_id: ctx.user.id, author_email: ctx.user.email ?? ctx.user.id, is_staff: false, body,
  }]).select("id,author_email,is_staff,body,created_at").single();
  if (error) throw dbError(error);
  return Response.json({ reply: data }, { status: 201 });
});
