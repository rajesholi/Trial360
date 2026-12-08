import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { dbError, idParam } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";

const schema = z.object({ note: z.string().trim().min(3).max(4000) }).strict();

// Closes an oversight query with how it was resolved (OVS-04). Audited by the database.
export const POST = handle(async (req: Request, { params }: { params: Promise<{ queryId: string }> }) => {
  const ctx = await requireUser(req);
  const id = idParam((await params).queryId);
  const body = await parseBody(req, schema);
  const { error } = await ctx.db.rpc("close_oversight_query", { p_query: id, p_note: body.note });
  if (error) throw dbError(error);
  return Response.json({ ok: true });
});
