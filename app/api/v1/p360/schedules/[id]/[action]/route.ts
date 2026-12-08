import { requireUser } from "@/lib/api/auth";
import { idParam } from "@/lib/api/db";
import { handle, notFound, parseBody } from "@/lib/api/http";
import { p360DbError } from "@/lib/api/p360";
import { reasonSchema } from "@/lib/api/p360-library";

const ACTIONS: Record<string, string> = {
  activate: "p360_activate_schedule", // Investigator / PI: draft -> active; windows created for enrolled participants
  end: "p360_end_schedule",           // Investigator / PI: active -> ended; windows not started are cancelled
  discard: "p360_discard_schedule",   // editors: draft -> discarded (soft delete)
};

// Activate, end or discard a schedule entry with a reason (written to p360_audit_trail by the database).
export const POST = handle(async (req: Request, { params }: { params: Promise<{ id: string; action: string }> }) => {
  const ctx = await requireUser(req);
  const { id: raw, action } = await params;
  const fn = ACTIONS[action];
  if (!fn) throw notFound();
  const id = idParam(raw);
  const body = await parseBody(req, reasonSchema);
  const { data, error } = await ctx.db.rpc(fn, { p_schedule: id, p_reason: body.reason });
  if (error) throw p360DbError(error);
  return Response.json({ ok: true, windows: typeof data === "number" ? data : null });
});
