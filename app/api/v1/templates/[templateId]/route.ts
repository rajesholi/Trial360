import { z } from "zod";
import { requirePermission, requireUser } from "@/lib/api/auth";
import { idParam, reason, rowVersion, updateVersioned } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";
import type { Template } from "@/lib/api/templates";

const patchSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().max(1000).nullish(),
  version_label: z.string().trim().max(50).nullish(),
  status: z.enum(["active", "retired"]).optional(),
  row_version: rowVersion,
  change_reason: reason,
}).strict();

// Renames, re-describes, retires or reactivates a template. Templates are never deleted; the file never changes.
export const PATCH = handle(async (req: Request, { params }: { params: Promise<{ templateId: string }> }) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "invite_users");
  const id = idParam((await params).templateId);
  const { row_version, ...patch } = await parseBody(req, patchSchema);
  const row = await updateVersioned<Template>(ctx, "document_templates", { id }, row_version, patch);
  return Response.json(row);
});
