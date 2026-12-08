import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { reason } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";
import { site360DbError } from "@/lib/api/site360";

// Part 65b: the site ticks which participants must re-consent to a new consent form version (the IRB decides who;
// nobody is flagged automatically). Participants who already signed this version are skipped.
const schema = z.object({
  site_id: z.string().uuid(),
  study_id: z.string().uuid(),
  form_id: z.string().uuid(),
  participant_ids: z.array(z.string().uuid()).min(1, "Tick at least one participant").max(500),
  reason,
});

export const POST = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const body = await parseBody(req, schema);
  const { data, error } = await ctx.db.rpc("site360_flag_reconsent", {
    p_site: body.site_id, p_study: body.study_id, p_form: body.form_id, p_participants: body.participant_ids, p_reason: body.reason,
  });
  if (error) throw site360DbError(error);
  return Response.json({ flagged: data ?? 0 }, { status: 201 });
});
