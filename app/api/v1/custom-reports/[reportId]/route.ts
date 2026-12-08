import { z } from "zod";
import { requirePermission, requireUser } from "@/lib/api/auth";
import { dbError, idParam, reason, rowVersion, updateVersioned } from "@/lib/api/db";
import { forbidden, handle, notFound, parseBody } from "@/lib/api/http";
import { hasPermission, type Role } from "@/lib/permissions";
import { REPORT_COLUMNS, definitionSchema } from "@/lib/api/reportBuilder";

const schema = z.object({
  row_version: rowVersion,
  reason,
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  shared: z.boolean().optional(),
  definition: definitionSchema.optional(),
}).strict();

// Change a saved report: its owner, or a quality lead for a shared one (row-level security decides).
export const PATCH = handle(async (req: Request, { params }: { params: Promise<{ reportId: string }> }) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "view_document");
  const id = idParam((await params).reportId);
  const body = await parseBody(req, schema);
  const quality = hasPermission(ctx.role as Role, "run_quality_checks");
  if (body.shared && !quality) throw forbidden("Only quality leads can share reports with the organisation");
  const { data: current, error } = await ctx.db.from("custom_reports").select("owner_id, shared").eq("id", id).is("removed_at", null).maybeSingle();
  if (error) throw dbError(error);
  if (!current) throw notFound();
  if (current.owner_id !== ctx.user.id && !(current.shared && quality)) throw forbidden("Only the owner or a quality lead can change this report");
  const { row_version, reason: why, ...patch } = body;
  const data = await updateVersioned<Record<string, unknown>>(ctx, "custom_reports", { id }, row_version, { ...patch, change_reason: why });
  const keep = REPORT_COLUMNS.split(", ");
  return Response.json({ ...Object.fromEntries(Object.entries(data).filter(([k]) => keep.includes(k))), mine: data.owner_id === ctx.user.id });
});
