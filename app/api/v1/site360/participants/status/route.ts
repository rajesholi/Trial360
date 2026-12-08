import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { handle, parseBody } from "@/lib/api/http";
import { p360DbError } from "@/lib/api/p360";

// Statuses a site can move a participant to (Fix 19). The database function decides which moves are allowed from the
// current status, stamps enrolment / withdrawal dates with the server clock and writes the audit entry.
const PARTICIPANT_STATUS_TARGETS = [
  "enrolled", "active", "follow_up", "completed", "withdrawn", "screen_failed", "lost_to_follow_up",
] as const;

const schema = z.object({
  participant_id: z.string().uuid(),
  status: z.enum(PARTICIPANT_STATUS_TARGETS),
  reason: z.string().trim().min(3, "Give a reason (at least 3 characters).").max(1000),
});

// Site staff: change a participant's status in Site360. Diary windows in Participant360 follow through the
// participants trigger (Part 47).
export const POST = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const body = await parseBody(req, schema);

  const { data, error } = await ctx.db.rpc("site360_set_participant_status", {
    p_participant: body.participant_id, p_status: body.status, p_reason: body.reason,
  });
  if (error) throw p360DbError(error);
  const row = (Array.isArray(data) ? data[0] : data) as
    { status: string; enrolled_at: string | null; withdrawn_at: string | null } | undefined;
  if (!row) throw new Error("Status change was not recorded");

  return Response.json({ ok: true, ...row });
});
