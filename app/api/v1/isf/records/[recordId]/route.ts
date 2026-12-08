import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { idParam } from "@/lib/api/db";
import { inBackground } from "@/lib/api/background";
import { handle, parseBody } from "@/lib/api/http";
import { indexIsfRecords } from "@/lib/api/isfText";
import { isfDbError, recordFields, uuid } from "../../_lib/isf";

const reason = z.string().trim().min(3, "Give a reason of at least 3 characters").max(2000);

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("new_version"), receipt_id: uuid, note: z.string().trim().min(3, "Say what changed (at least 3 characters)").max(2000) }).strict(),
  z.object({ action: z.literal("update"), ...recordFields, reason }).strict(),
  z.object({ action: z.literal("move"), item_id: uuid, reason }).strict(),
  z.object({ action: z.enum(["submit", "approve", "return"]), comment: z.string().trim().max(2000).default("") }).strict(),
  z.object({ action: z.literal("comment"), text: z.string().trim().min(1, "Write a comment").max(2000) }).strict(),
  z.object({ action: z.literal("archive"), reason }).strict(),
  z.object({ action: z.literal("restore"), reason }).strict(),
]);

// Changes to one ISF record. Each runs in an ISF database function (rights, server time, audit trail).
export const POST = handle(async (req: Request, { params }: { params: Promise<{ recordId: string }> }) => {
  const ctx = await requireUser(req);
  const id = idParam((await params).recordId);
  const b = await parseBody(req, schema);

  const rpc = await (() => {
    switch (b.action) {
      case "new_version": return ctx.db.rpc("isf_add_version", { p_doc: id, p_receipt: b.receipt_id, p_note: b.note });
      case "update": return ctx.db.rpc("isf_update_record", {
        p_doc: id, p_title: b.title, p_record_label: b.record_label, p_received_date: b.received_date, p_effective_date: b.effective_date,
        p_expiry_date: b.expiry_date, p_paper_location: b.paper_location, p_reason: b.reason,
      });
      case "move": return ctx.db.rpc("isf_move_record", { p_doc: id, p_item: b.item_id, p_reason: b.reason });
      case "comment": return ctx.db.rpc("isf_comment_record", { p_doc: id, p_text: b.text });
      case "archive": return ctx.db.rpc("isf_archive_record", { p_doc: id, p_reason: b.reason });
      case "restore": return ctx.db.rpc("isf_restore_record", { p_doc: id, p_reason: b.reason });
      default: return ctx.db.rpc("isf_review_record", { p_doc: id, p_action: b.action, p_comment: b.comment });
    }
  })();
  if (rpc.error) throw isfDbError(rpc.error);
  // Ask Trinity page text (Part 67): a new file, a newly Approved record or a move can change what the AI may read.
  if (["new_version", "approve", "move"].includes(b.action)) await inBackground(() => indexIsfRecords([id]));
  return Response.json({ result: rpc.data ?? null });
});
