import { z } from "zod";
import { requireAdminConsole } from "@/lib/api/admin";
import { idParam } from "@/lib/api/db";
import { handle, notFound, parseBody } from "@/lib/api/http";

const schema = z.object({ body: z.string().trim().min(1, "Write a reply").max(5000) });

// Platform admins only (Part 43 F): a staff reply on a Site360 ticket. Site360 tickets keep replies as lines of
// text; the line is now stamped by the server (UTC), never the browser (Rule 10). An Open ticket moves to In progress.
export const POST = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const ctx = await requireAdminConsole(req);
  const id = idParam((await params).id);
  const { body } = await parseBody(req, schema);
  const { data: t, error: readErr } = await ctx.db.from("site360_support_tickets").select("id,status,replies").eq("id", id).maybeSingle();
  if (readErr) throw new Error(readErr.message);
  if (!t) throw notFound("Ticket not found");

  const stamp = new Date().toISOString().replace("T", " ").slice(0, 19) + " UTC";
  const line = `[${stamp} - ${ctx.user.email} (Site360 Support)]: ${body.replace(/\s*\n\s*/g, " ")}`;
  const replies = (t.replies ? `${t.replies}\n` : "") + line;
  const status = t.status === "Open" ? "In progress" : t.status;
  const { error } = await ctx.db.from("site360_support_tickets").update({ replies, status }).eq("id", id);
  if (error) throw new Error(error.message);
  return Response.json({ earlier_replies: replies, status }, { status: 201 });
});
