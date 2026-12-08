import { z } from "zod";
import { overrideReasonCheck } from "@/lib/api/ai";
import { requirePermission, requireUser } from "@/lib/api/auth";
import { dbError, idParam, loadStudy } from "@/lib/api/db";
import { handle, invalidRequest, notFound } from "@/lib/api/http";
import { inBackground } from "@/lib/api/background";
import { afterNewFiles } from "@/lib/api/renditions";

type Params = { params: Promise<{ studyId: string; itemId: string }> };
// The body is optional; ai_override_reason is needed only when the AI flagged the item (Fix 6).
const schema = z.object({ ai_override_reason: z.string().max(1000).optional() }).strict();

// Files a verified, indexed intake item into the TMF as a Draft document (one transaction, audited).
export const POST = handle(async (req: Request, { params }: Params) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "upload_document");
  const p = await params;
  const study = await loadStudy(ctx, p.studyId);
  const id = idParam(p.itemId);

  const text = await req.text();
  let raw: unknown = {};
  try { if (text.trim()) raw = JSON.parse(text); } catch { throw invalidRequest("Request body must be valid JSON"); }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw invalidRequest("Request body is invalid");

  const { data: item, error } = await ctx.db.from("intake_items").select("id, artifact_num").eq("id", id).eq("study_id", study.id).maybeSingle();
  if (error) throw dbError(error);
  if (!item) throw notFound();
  const note = await overrideReasonCheck(ctx, id, item.artifact_num, parsed.data.ai_override_reason);

  const { data: documentId, error: fileErr } = await ctx.db.rpc("file_intake_item", { p_item_id: id });
  if (fileErr) throw dbError(fileErr);
  // AI-06: record what the person actually filed against the item's AI recommendations. AI is never
  // in the critical path, so a failure here does not undo or fail the filing.
  const { error: settleErr } = await ctx.db.rpc("settle_ai_recommendations", { p_intake: id, p_note: note ? `Filed against the AI warning: ${note}` : null });
  if (settleErr) console.error("Could not settle AI recommendations:", settleErr.message);
  await inBackground(() => afterNewFiles([documentId as string]));   // full-text index (NAV-07) and derived files (DI-04)
  return Response.json({ document_id: documentId }, { status: 201 });
});
