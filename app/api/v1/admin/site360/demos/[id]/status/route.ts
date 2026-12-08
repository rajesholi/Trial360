import { z } from "zod";
import { requireAdminConsole } from "@/lib/api/admin";
import { idParam } from "@/lib/api/db";
import { handle, notFound, parseBody } from "@/lib/api/http";

const schema = z.object({
  status: z.enum(["Pending", "Confirmed", "Completed", "Cancelled", "Converted"]),
  notes: z.string().trim().max(5000).nullable().optional(),
});

// Platform admins only (Part 43 F): a Site360 demo request's status and internal notes, as the admin's own session
// (the database records who confirmed it). Logged in admin_access_log.
export const POST = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const ctx = await requireAdminConsole(req);
  const id = idParam((await params).id);
  const body = await parseBody(req, schema);
  const patch: { status: string; notes?: string | null } = { status: body.status };
  if (body.notes !== undefined) patch.notes = body.notes || null;
  const { data, error } = await ctx.userDb.from("site360_demo_requests").update(patch).eq("id", id)
    .select("id,status,notes,confirmed_at,confirmed_by");
  if (error) throw new Error(error.message);
  if (!data?.length) throw notFound("Demo request not found");
  return Response.json({ demo: data[0] });
});
