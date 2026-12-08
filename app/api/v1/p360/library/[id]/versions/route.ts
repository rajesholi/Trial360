import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { idParam } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";
import { p360DbError } from "@/lib/api/p360";

const schema = z.object({ change_note: z.string().trim().max(1000).optional() });

// Start a new draft version, copied from the latest published one (published versions never change, P46-6).
export const POST = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const ctx = await requireUser(req);
  const id = idParam((await params).id);
  const body = await parseBody(req, schema);
  const { data, error } = await ctx.db.rpc("p360_new_version", { p_instrument: id, p_change_note: body.change_note ?? null });
  if (error) throw p360DbError(error);
  return Response.json({ version_id: data }, { status: 201 });
});
