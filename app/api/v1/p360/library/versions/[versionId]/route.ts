import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { idParam } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";
import { p360DbError } from "@/lib/api/p360";
import { requireSupported } from "@/lib/api/p360-library";

const schema = z.object({
  questionnaire: z.record(z.string(), z.unknown()),
  change_note: z.string().trim().max(1000).optional(),
});

// Save a draft. The TypeScript check lists every problem; the database checks again, rebuilds the questions index,
// refuses anything that is not a draft, and writes the content hash to the audit trail.
export const PUT = handle(async (req: Request, { params }: { params: Promise<{ versionId: string }> }) => {
  const ctx = await requireUser(req);
  const id = idParam((await params).versionId);
  const body = await parseBody(req, schema);
  requireSupported(body.questionnaire);
  const { data, error } = await ctx.db.rpc("p360_save_draft", {
    p_version: id, p_questionnaire: body.questionnaire, p_change_note: body.change_note ?? null,
  });
  if (error) throw p360DbError(error);
  return Response.json(data);
});
