import { requireUser } from "@/lib/api/auth";
import { idParam } from "@/lib/api/db";
import { handle } from "@/lib/api/http";
import { site360DbError } from "@/lib/api/site360";

// Part 65b: what an inspector would ask about this participant's consent: no consent recorded, or enrolment, study
// product or diary entries dated before the first consent (each a possible protocol deviation for the site to review).
export const GET = handle(async (req: Request, { params }: { params: Promise<{ participantId: string }> }) => {
  const ctx = await requireUser(req);
  const id = idParam((await params).participantId);
  const { data, error } = await ctx.db.rpc("site360_consent_checks", { p_participant: id });
  if (error) throw site360DbError(error);
  return Response.json({ checks: data ?? [] });
});
