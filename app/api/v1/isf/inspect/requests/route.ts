import { z } from "zod";
import { handle, parseBody } from "@/lib/api/http";
import { serviceClient } from "@/lib/api/service";
import { requireVisitor } from "../../_lib/inspect";

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("list") }).strict(),
  z.object({
    action: z.literal("create"), kind: z.enum(["document", "clarification"]),
    subject: z.string().trim().min(3, "Write a short subject").max(300), detail: z.string().trim().max(4000).default(""),
    record_id: z.string().uuid().nullable().default(null),
  }).strict(),
]);

// ISF-D33: the visitor asks the site for a document or a clarification, and sees the site's answers to their requests.
export const POST = handle(async (req: Request) => {
  const s = await requireVisitor(req);
  const b = await parseBody(req, schema);
  const db = serviceClient();
  if (b.action === "create") {
    const { data: id, error } = await db.rpc("isf_inspection_request", { p_session: s.id, p_kind: b.kind, p_subject: b.subject, p_detail: b.detail, p_record: b.record_id });
    if (error) throw new Error(`The request could not be saved: ${error.message}`);
    return Response.json({ id }, { status: 201 });
  }
  const { data, error } = await db.from("isf_inspection_requests")
    .select("id, kind, subject, detail, record_id, status, response, response_record_id, scope_extended, responded_at, created_at")
    .eq("session_id", s.id).order("created_at", { ascending: false });
  if (error) throw new Error(`Requests could not be read: ${error.message}`);
  // An attached record is shown only if it is in this link's scope (the site may attach without adding it to the link).
  const rows = await Promise.all((data ?? []).map(async (r) => {
    if (!r.response_record_id) return r;
    const { data: rec } = await db.rpc("isf_inspection_record", { p_session: s.id, p_record: r.response_record_id });
    return (rec as { id?: string } | null)?.id ? r : { ...r, response_record_id: null };
  }));
  return Response.json({ data: rows });
});
