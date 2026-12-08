import { z } from "zod";
import { requirePermission, requireUser } from "@/lib/api/auth";
import { dbError, reason } from "@/lib/api/db";
import { forbidden, handle, invalidRequest, parseBody } from "@/lib/api/http";
import { hasPermission, type Role } from "@/lib/permissions";
import { REPORT_COLUMNS as COLUMNS, definitionSchema } from "@/lib/api/reportBuilder";

const schema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(1000).nullable().optional(),
  shared: z.boolean().default(false),
  definition: definitionSchema,
  reason,
}).strict();

// Saved custom reports (RPT-05, Part 40): the caller's own and those shared with the organisation.
export const GET = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "view_document");
  const { data, error } = await ctx.db.from("custom_reports").select(COLUMNS).is("removed_at", null).order("name");
  if (error) throw dbError(error);
  return Response.json({ data: (data ?? []).map((r) => ({ ...r, mine: r.owner_id === ctx.user.id })) });
});

// Save a report definition. Sharing it with the organisation needs run_quality_checks.
export const POST = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "view_document");
  const body = await parseBody(req, schema);
  if (body.shared && !hasPermission(ctx.role as Role, "run_quality_checks")) throw forbidden("Only quality leads can share reports with the organisation");
  const { data, error } = await ctx.db.from("custom_reports")
    .insert([{ name: body.name, description: body.description ?? null, shared: body.shared, definition: body.definition, change_reason: body.reason }])
    .select(COLUMNS).single();
  if (error) throw error.code === "23505" ? invalidRequest("You already have a report with that name") : dbError(error);
  return Response.json({ ...data, mine: true }, { status: 201 });
});
