import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { inBackground } from "@/lib/api/background";
import { handle, parseBody } from "@/lib/api/http";
import { indexIsfRecords } from "@/lib/api/isfText";
import { isfDbError, recordFields, uuid } from "../_lib/isf";

const schema = z.object({
  item_id: uuid, receipt_id: uuid, ...recordFields, note: z.string().trim().max(2000).default(""),
  // Needed when filing against an AI warning (Phase 4, Fix 6 rule); checked by isf_add_record.
  ai_override_reason: z.string().trim().max(2000).default(""),
}).strict();

// File a record to an ISF Index placeholder from an upload receipt (POST /api/v1/isf/uploads). Starts as Draft, v1.
export const POST = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const b = await parseBody(req, schema);
  const { data, error } = await ctx.db.rpc("isf_add_record", {
    p_item: b.item_id, p_receipt: b.receipt_id, p_title: b.title, p_record_label: b.record_label, p_received_date: b.received_date,
    p_effective_date: b.effective_date, p_expiry_date: b.expiry_date, p_paper_location: b.paper_location, p_note: b.note, p_ai_override_reason: b.ai_override_reason,
  });
  if (error) throw isfDbError(error);
  await inBackground(() => indexIsfRecords([data as string]));   // Ask Trinity page text (Part 67), only if the site switched it on
  return Response.json({ record_id: data }, { status: 201 });
});
