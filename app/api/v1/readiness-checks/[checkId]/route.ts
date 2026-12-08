import { z } from "zod";
import { requirePermission, requireUser } from "@/lib/api/auth";
import { dbError } from "@/lib/api/db";
import { conflict, handle, invalidRequest, parseBody } from "@/lib/api/http";
import { loadCheck } from "@/lib/api/readiness";

const schema = z.object({
  answers: z.array(z.object({
    id: z.string().uuid(),
    row_version: z.number().int().positive(),
    answer: z.enum(["yes", "no", "na"]).nullable(),
    note: z.string().trim().max(2000).nullable().optional(),
  }).strict()).min(1).max(200),
}).strict();

export const GET = handle(async (req: Request, { params }: { params: Promise<{ checkId: string }> }) => {
  const ctx = await requireUser(req);
  return Response.json(await loadCheck(ctx, (await params).checkId));
});

// Answer items: Yes / No / N/A with a note ("No" needs one). The database stamps who answered and when.
export const PATCH = handle(async (req: Request, { params }: { params: Promise<{ checkId: string }> }) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "run_quality_checks");
  const check = await loadCheck(ctx, (await params).checkId);
  if (check.status === "completed") throw invalidRequest("This check is complete and read-only");
  const body = await parseBody(req, schema);
  const ids = new Set(check.answers.map((a) => a.id));
  for (const a of body.answers) {
    if (!ids.has(a.id)) throw invalidRequest("Item not found in this check");
    if (a.answer === "no" && (a.note ?? "").length < 3) throw invalidRequest("Say what is missing when the answer is No");
  }
  for (const a of body.answers) {
    const { data, error } = await ctx.db.from("readiness_check_answers")
      .update({ answer: a.answer, note: a.note ?? null, change_reason: "Readiness check answer" })
      .eq("id", a.id).eq("check_id", check.id).eq("row_version", a.row_version).select("id").maybeSingle();
    if (error) throw dbError(error);
    if (!data) throw conflict("This item was changed by someone else. Reload the check and try again.");
  }
  return Response.json(await loadCheck(ctx, check.id));
});
