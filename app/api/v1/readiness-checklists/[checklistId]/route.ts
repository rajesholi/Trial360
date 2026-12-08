import { z } from "zod";
import { requirePermission, requireUser } from "@/lib/api/auth";
import { reason, rowVersion, updateVersioned } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";
import { itemSchema, loadChecklist, replaceItems } from "@/lib/api/readiness";

const schema = z.object({
  row_version: rowVersion,
  reason,
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  active: z.boolean().optional(),
  items: z.array(itemSchema).min(1).max(200).optional(),
}).strict();

export const GET = handle(async (req: Request, { params }: { params: Promise<{ checklistId: string }> }) => {
  const ctx = await requireUser(req);
  return Response.json(await loadChecklist(ctx, (await params).checklistId));
});

// Change a template: rename, describe, switch on/off, or replace its item list. Checks already started keep the
// items they copied (D190).
export const PATCH = handle(async (req: Request, { params }: { params: Promise<{ checklistId: string }> }) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "run_quality_checks");
  const list = await loadChecklist(ctx, (await params).checklistId);
  const body = await parseBody(req, schema);
  const patch: Record<string, unknown> = { change_reason: body.reason };
  if (body.name !== undefined) patch.name = body.name;
  if (body.description !== undefined) patch.description = body.description;
  if (body.active !== undefined) patch.active = body.active;
  await updateVersioned(ctx, "readiness_checklists", { id: list.id }, body.row_version, patch);
  if (body.items) await replaceItems(ctx, list, body.items, body.reason);
  return Response.json(await loadChecklist(ctx, list.id));
});
