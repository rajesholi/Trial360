import { requireUser } from "@/lib/api/auth";
import { dbError, idParam } from "@/lib/api/db";
import { handle, notFound } from "@/lib/api/http";

// Removes a saved view (NAV-09). Soft: the row stays, stamped by the database.
export const POST = handle(async (req: Request, { params }: { params: Promise<{ viewId: string }> }) => {
  const ctx = await requireUser(req);
  const id = idParam((await params).viewId);
  // The value is a marker only; the database replaces it with its own time.
  const { data, error } = await ctx.db.from("navigator_saved_views").update({ removed_at: "now" }).eq("id", id).is("removed_at", null).select("id").maybeSingle();
  if (error) throw dbError(error);
  if (!data) throw notFound();
  return Response.json({ ok: true });
});
