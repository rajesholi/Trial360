import { z } from "zod";
import { requirePermission, requireUser } from "@/lib/api/auth";
import { idParam, reason, rowVersion, updateVersioned } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";

const schema = z.object({
  name: z.string().trim().min(2).max(200).optional(),
  description: z.string().trim().max(1000).nullish(),
  status: z.enum(["active", "retired"]).optional(),
  row_version: rowVersion,
  change_reason: reason,
}).strict();

// Rename, describe, retire or reactivate an organisation document type. Its record type never changes; types are never deleted.
export const PATCH = handle(async (req: Request, { params }: { params: Promise<{ typeId: string }> }) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "invite_users");
  const id = idParam((await params).typeId);
  const { row_version, ...patch } = await parseBody(req, schema);
  return Response.json(await updateVersioned(ctx, "org_document_types", { id }, row_version, patch));
});
