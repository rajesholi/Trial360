import { z } from "zod";
import { requirePermission, requireUser } from "@/lib/api/auth";
import { dbError, reason } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";
import { INSPECTION_TYPES, itemSchema, listChecklists, loadChecklist, replaceItems } from "@/lib/api/readiness";

const schema = z.object({
  name: z.string().trim().min(1).max(120),
  inspection_type: z.enum(INSPECTION_TYPES),
  description: z.string().trim().max(2000).nullable().optional(),
  items: z.array(itemSchema.omit({ id: true })).min(1).max(200),
  reason,
}).strict();

// Readiness checklist templates (HLT-07, Part 39): everyone in the organisation reads them.
export const GET = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  return Response.json({ data: await listChecklists(ctx) });
});

// Quality leads add a template with its items; the database audits each row with the reason.
export const POST = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "run_quality_checks");
  const body = await parseBody(req, schema);
  const { data, error } = await ctx.db.from("readiness_checklists")
    .insert([{ name: body.name, inspection_type: body.inspection_type, description: body.description ?? null, change_reason: body.reason }])
    .select("id").single();
  if (error) throw dbError(error);
  await replaceItems(ctx, { id: data.id, items: [] }, body.items, body.reason);
  return Response.json(await loadChecklist(ctx, data.id), { status: 201 });
});
