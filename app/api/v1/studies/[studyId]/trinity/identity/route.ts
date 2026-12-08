import { requirePermission, requireUser } from "@/lib/api/auth";
import { loadStudy } from "@/lib/api/db";
import { handle } from "@/lib/api/http";
import { activeIdentity, withoutModel } from "@/lib/api/trinity";

// The protocol profile Trinity extracted from the Study Vault's latest protocol (AI output; the model name stays internal).
export const GET = handle(async (req: Request, { params }: { params: Promise<{ studyId: string }> }) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "view_document");
  const study = await loadStudy(ctx, (await params).studyId);
  return Response.json({ data: withoutModel(await activeIdentity(ctx, study)) });
});
