import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { idParam, isoDate } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";
import { site360DbError } from "@/lib/api/site360";
import { IP_TXN_TYPES } from "@/lib/site360Study";

// Part 62a (D211): record one movement of an IP item in the accountability ledger. The balance, who and when are set
// by the database; a correction needs a reason; dispensing and returns name the participant.
const schema = z.object({
  type: z.enum(IP_TXN_TYPES),
  quantity: z.number().finite().refine((n) => n !== 0, "Enter a quantity").refine((n) => Math.abs(n) <= 1_000_000, "That quantity is too large"),
  event_date: isoDate,
  participant_id: z.string().uuid().nullish(),
  notes: z.string().trim().max(1000).default(""),
  reason: z.string().trim().max(1000).default(""),
});

export const POST = handle(async (req: Request, { params }: { params: Promise<{ itemId: string }> }) => {
  const ctx = await requireUser(req);
  const itemId = idParam((await params).itemId);
  const body = await parseBody(req, schema);
  const { data, error } = await ctx.db.rpc("site360_ip_record", {
    p_item: itemId, p_type: body.type, p_quantity: body.quantity, p_event_date: body.event_date,
    p_participant: body.participant_id ?? null, p_notes: body.notes, p_reason: body.reason,
  });
  if (error) throw site360DbError(error);
  return Response.json(data, { status: 201 });
});
