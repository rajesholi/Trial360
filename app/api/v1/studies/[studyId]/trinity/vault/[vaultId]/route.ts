import { z } from "zod";
import { requirePermission, requireUser } from "@/lib/api/auth";
import { idParam, loadStudy, reason } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";
import { removeVaultDocument } from "@/lib/api/trinity";

type P = { params: Promise<{ studyId: string; vaultId: string }> };
const schema = z.object({ reason });

// Soft removal: the row stays, with who, when (database clock) and why.
export const DELETE = handle(async (req: Request, { params }: P) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "upload_document");
  const { studyId, vaultId } = await params;
  const study = await loadStudy(ctx, studyId);
  const body = await parseBody(req, schema);
  return Response.json(await removeVaultDocument(ctx, study, idParam(vaultId), body.reason));
});
