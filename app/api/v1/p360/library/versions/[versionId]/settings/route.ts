import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { idParam } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";
import { p360DbError } from "@/lib/api/p360";

const schema = z.object({
  view_period_days: z.number().int().min(0).max(90),
  allow_read_aloud: z.boolean(),
  fixed_text_size: z.boolean(),
  show_trend: z.boolean(),
});

// Participant settings of a draft questionnaire version (Parts 57 and 59): how long participants see past answers,
// read aloud, fixed text size, trend chart. Frozen with the version on publish; every change audited.
export const PUT = handle(async (req: Request, { params }: { params: Promise<{ versionId: string }> }) => {
  const ctx = await requireUser(req);
  const id = idParam((await params).versionId);
  const b = await parseBody(req, schema);
  const { error } = await ctx.db.rpc("p360_save_version_settings", {
    p_version: id, p_view_period_days: b.view_period_days, p_allow_read_aloud: b.allow_read_aloud,
    p_fixed_text_size: b.fixed_text_size, p_show_trend: b.show_trend,
  });
  if (error) throw p360DbError(error);
  return Response.json({ ok: true });
});
