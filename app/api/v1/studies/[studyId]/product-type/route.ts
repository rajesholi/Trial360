import { z } from "zod";
import { requirePermission, requireUser } from "@/lib/api/auth";
import { dbError, loadStudy, reason } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";

const schema = z.object({ product_type: z.enum(["drug", "biologic", "device", "combination"]), reason }).strict();
type Params = { params: Promise<{ studyId: string }> };

// Study product type (Part 33b, D148): device and combination studies use the Reference Model's device-only artifacts
// and device plan items. Audited by the database.
export const GET = handle(async (req: Request, { params }: Params) => {
  const ctx = await requireUser(req);
  const study = await loadStudy(ctx, (await params).studyId);
  const { data, error } = await ctx.db.from("studies").select("product_type").eq("id", study.id).single();
  if (error) throw dbError(error);
  return Response.json({ study_id: study.id, product_type: data.product_type });
});

export const PUT = handle(async (req: Request, { params }: Params) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "edit_study");
  const study = await loadStudy(ctx, (await params).studyId);
  const body = await parseBody(req, schema);
  const { data, error } = await ctx.db.rpc("set_study_product_type", { p_study: study.id, p_type: body.product_type, p_reason: body.reason });
  if (error) throw dbError(error);
  return Response.json({ study_id: study.id, product_type: body.product_type, artifacts_changed: data as number });
});
