import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { handle, parseBody } from "@/lib/api/http";
import { site360DbError } from "@/lib/api/site360";

// Part 65b: record a withdrawal and its kind (FDA 2008: data collected before the withdrawal stays).
//   treatment_stopped  stopped study treatment, still followed up      -> Follow-up, diary continues
//   visits_stopped     stopped visits, remote follow-up only           -> Follow-up, diary continues
//   consent_withdrawn  withdrew consent for further follow-up          -> Withdrawn, diary windows cancelled, reminders stop
const schema = z.object({
  participant_id: z.string().uuid(),
  type: z.enum(["treatment_stopped", "visits_stopped", "consent_withdrawn"]),
  reason: z.string().trim().min(3, "Give a reason of at least 3 characters").max(1000),
});

export const POST = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const body = await parseBody(req, schema);
  const { data, error } = await ctx.db.rpc("site360_withdraw_participant", {
    p_participant: body.participant_id, p_type: body.type, p_reason: body.reason,
  });
  if (error) throw site360DbError(error);
  const row = (Array.isArray(data) ? data[0] : data) as { status: string; withdrawal_type: string; withdrawn_at: string | null } | undefined;
  if (!row) throw new Error("Withdrawal was not recorded");
  return Response.json({ ok: true, ...row });
});
