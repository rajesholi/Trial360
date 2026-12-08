import { z } from "zod";
import { requireAdminConsole } from "@/lib/api/admin";
import { idParam, reason } from "@/lib/api/db";
import { conflict, handle, invalidRequest, notFound, parseBody } from "@/lib/api/http";

const schema = z.object({ org_id: z.string().uuid(), reason });

// Platform admins only (Part 43 B): deactivates one user's role in one organisation, with a required reason.
// Their login and history are kept (decision 6). admin_deactivate_user_role (service role only) makes the change and
// writes the client's audit entry, with the admin and the reason, in one transaction.
export const POST = handle(async (req: Request, { params }: { params: Promise<{ userId: string }> }) => {
  const ctx = await requireAdminConsole(req);
  const userId = idParam((await params).userId);
  const body = await parseBody(req, schema);

  const { data: role, error: readErr } = await ctx.db.from("user_roles").select("id")
    .eq("user_id", userId).eq("org_id", body.org_id).maybeSingle();
  if (readErr) throw new Error(readErr.message);
  if (!role) throw notFound("This user has no role in that organisation");

  const { error } = await ctx.db.rpc("admin_deactivate_user_role", {
    p_role_id: role.id, p_admin_id: ctx.user.id, p_admin_email: ctx.user.email ?? "", p_reason: body.reason,
  });
  if (error) {
    if (error.code === "55000") throw conflict(error.message);
    if (error.code === "22023") throw invalidRequest(error.message);
    if (error.code === "P0002") throw notFound(error.message);
    throw new Error(error.message);
  }
  return Response.json({ deactivated: true });
});
