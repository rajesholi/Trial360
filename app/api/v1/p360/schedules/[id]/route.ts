import { requireUser } from "@/lib/api/auth";
import { idParam } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";
import { p360DbError } from "@/lib/api/p360";
import { checkSchedule, scheduleArgs, scheduleSchema } from "@/lib/api/p360-schedules";

// Change a draft schedule entry. Active and ended entries are locked by the database (P47-2).
export const PUT = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const ctx = await requireUser(req);
  const id = idParam((await params).id);
  const body = await parseBody(req, scheduleSchema);
  checkSchedule(body);
  const { error } = await ctx.db.rpc("p360_save_schedule", scheduleArgs(id, body));
  if (error) throw p360DbError(error);
  return Response.json({ id });
});
