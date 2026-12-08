import { z } from "zod";
import { requirePermission, requireUser } from "@/lib/api/auth";
import { dbError, idParam, reason } from "@/lib/api/db";
import { forbidden, handle, notFound, parseBody } from "@/lib/api/http";
import { hasPermission, type Role } from "@/lib/permissions";

const schema = z.object({ reason }).strict();

// Remove a saved report (soft; audited with the reason). Its owner, or a quality lead for a shared one.
export const POST = handle(async (req: Request, { params }: { params: Promise<{ reportId: string }> }) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "view_document");
  const id = idParam((await params).reportId);
  const body = await parseBody(req, schema);
  const { data: current, error: readErr } = await ctx.db.from("custom_reports").select("owner_id, shared").eq("id", id).is("removed_at", null).maybeSingle();
  if (readErr) throw dbError(readErr);
  if (!current) throw notFound();
  if (current.owner_id !== ctx.user.id && !(current.shared && hasPermission(ctx.role as Role, "run_quality_checks"))) throw forbidden("Only the owner or a quality lead can remove this report");
  // The database stamps removed_at with its own time.
  const { data, error } = await ctx.db.from("custom_reports").update({ removed_at: new Date(0).toISOString(), change_reason: body.reason }).eq("id", id).select("id").maybeSingle();
  if (error) throw dbError(error);
  if (!data) throw notFound();
  return Response.json({ ok: true });
});
