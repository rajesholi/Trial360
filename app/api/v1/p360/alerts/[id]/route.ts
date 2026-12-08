import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { handle, invalidRequest, parseBody } from "@/lib/api/http";
import { p360DbError } from "@/lib/api/p360";

type Params = { params: Promise<{ id: string }> };

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("acknowledge") }),
  z.object({
    action: z.literal("close"),
    outcome: z.enum(["no_action", "advice", "urgent_care", "ae_reported", "unreachable", "other"]),
    note: z.string().trim().min(3, "Add a note (at least 3 characters).").max(2000),
  }),
]);

// Coordinator, Investigator or PI: acknowledge an alert, or close it with the outcome and a note (Part 50).
export const POST = handle(async (req: Request, { params }: Params) => {
  const ctx = await requireUser(req);
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) throw invalidRequest("Invalid alert.");
  const b = await parseBody(req, schema);
  const { error } = b.action === "acknowledge"
    ? await ctx.db.rpc("p360_acknowledge_alert", { p_alert: id })
    : await ctx.db.rpc("p360_close_alert", { p_alert: id, p_outcome: b.outcome, p_note: b.note });
  if (error) throw p360DbError(error);
  return Response.json({ ok: true });
});
