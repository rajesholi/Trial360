import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { idParam } from "@/lib/api/db";
import { ApiError, handle, notFound, parseBody } from "@/lib/api/http";
import { p360DbError } from "@/lib/api/p360";
import { bankFromVersion } from "@/lib/p360/adaptive";

const schema = z.object({ adaptive: z.record(z.string(), z.unknown()).nullable() });

// Part 60 (D32): adaptive parameters of a draft questionnaire version. Checked against the version's questions (every
// choice question needs a and b; all optional; no other question types), then saved and audited. null removes them.
export const PUT = handle(async (req: Request, { params }: { params: Promise<{ versionId: string }> }) => {
  const ctx = await requireUser(req);
  const id = idParam((await params).versionId);
  const body = await parseBody(req, schema);
  if (body.adaptive) {
    const { data: v, error } = await ctx.db.from("instrument_versions").select("questionnaire").eq("id", id).maybeSingle();
    if (error) throw p360DbError(error);
    if (!v) throw notFound();
    const { problems } = bankFromVersion(v.questionnaire, body.adaptive);
    if (problems.length) throw new ApiError("invalid_request", `The adaptive parameters have ${problems.length} problem${problems.length === 1 ? "" : "s"}.`, { problems });
  }
  const { error } = await ctx.db.rpc("p360_save_adaptive", { p_version: id, p_adaptive: body.adaptive });
  if (error) throw p360DbError(error);
  return Response.json({ ok: true });
});
