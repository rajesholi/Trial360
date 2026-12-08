import { z } from "zod";
import { requirePermission, requireUser } from "@/lib/api/auth";
import { dbError, idParam, reason } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";

const schema = z.object({ reason }).strict();

// "Sync with File Plan" (WFL-03): drops this Draft's own step plan so the current File Plan applies
// when it is submitted. The database checks the status and audits the change with the reason.
export const POST = handle(async (req: Request, { params }: { params: Promise<{ documentId: string }> }) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "upload_document");
  const id = idParam((await params).documentId);
  const body = await parseBody(req, schema);
  const { error } = await ctx.db.rpc("sync_document_file_plan", { p_document: id, p_reason: body.reason });
  if (error) throw dbError(error);
  return Response.json({ ok: true });
});
