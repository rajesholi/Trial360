import { z } from "zod";
import { requireAdminConsole } from "@/lib/api/admin";
import { idParam } from "@/lib/api/db";
import { handle, notFound, parseBody } from "@/lib/api/http";

const schema = z.object({ status: z.enum(["Open", "In progress", "Resolved"]) });

// Platform admins only (Part 43 F): a Site360 ticket's status. The call is recorded in admin_access_log (Site360
// support tickets have no audit chain of their own; TMF360's audit_trail is not written from Site360, Rule 2).
export const POST = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const ctx = await requireAdminConsole(req);
  const id = idParam((await params).id);
  const { status } = await parseBody(req, schema);
  const { data, error } = await ctx.db.from("site360_support_tickets").update({ status }).eq("id", id).select("id,status");
  if (error) throw new Error(error.message);
  if (!data?.length) throw notFound("Ticket not found");
  return Response.json({ status });
});
