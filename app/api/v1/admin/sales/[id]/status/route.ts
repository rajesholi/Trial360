import { z } from "zod";
import { requireAdminConsole } from "@/lib/api/admin";
import { idParam } from "@/lib/api/db";
import { handle, notFound, parseBody } from "@/lib/api/http";

const schema = z.object({
  status: z.enum(["New", "Contacted", "Closed"]),
  notes: z.string().trim().max(5000).nullable().optional(),
});

// Platform admins only: a "Talk to sales" message's status and internal notes. Runs as the admin's session, so the
// database stamps updated_at / updated_by (stamp_sales_inquiry_update). Sales messages belong to no organisation, so
// the call is recorded in admin_access_log rather than a client's audit chain (same as demo requests).
export const POST = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const ctx = await requireAdminConsole(req);
  const id = idParam((await params).id);
  const body = await parseBody(req, schema);
  const patch: { status: string; notes?: string | null } = { status: body.status };
  if (body.notes !== undefined) patch.notes = body.notes || null;

  const { data, error } = await ctx.userDb.from("sales_inquiries").update(patch).eq("id", id).is("deleted_at", null)
    .select("id,status,notes,updated_at,updated_by");
  if (error) throw new Error(error.message);
  if (!data?.length) throw notFound("Sales message not found");
  return Response.json({ inquiry: data[0] });
});
