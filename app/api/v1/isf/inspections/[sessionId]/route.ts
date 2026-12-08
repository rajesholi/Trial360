import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { idParam } from "@/lib/api/db";
import { handle, notFound, parseBody } from "@/lib/api/http";
import { isfDbError, uuid } from "../../_lib/isf";
import { linkState } from "../../_lib/inspect";

// ISF Phase 6c: one inspection link with its requests and what the visitor opened. Read as the user (RLS).
export const GET = handle(async (req: Request, { params }: { params: Promise<{ sessionId: string }> }) => {
  const ctx = await requireUser(req);
  const id = idParam((await params).sessionId);
  const { data: s, error } = await ctx.db.from("isf_inspection_sessions").select("*").eq("id", id).maybeSingle();
  if (error) throw isfDbError(error);
  if (!s) throw notFound();
  const [requests, activity] = await Promise.all([
    ctx.db.from("isf_inspection_requests").select("*").eq("session_id", id).order("created_at", { ascending: false }),
    ctx.db.from("isf_inspection_activity").select("id, kind, record_id, detail, at").eq("session_id", id).order("at", { ascending: false }).limit(1000),
  ]);
  if (requests.error) throw isfDbError(requests.error);
  if (activity.error) throw isfDbError(activity.error);
  // Record titles for the activity list, read as the user (restricted records the reader may not see stay unnamed).
  const ids = [...new Set([...(activity.data ?? []), ...(requests.data ?? [])].flatMap((a) => [a.record_id, (a as { response_record_id?: string }).response_record_id]).filter(Boolean))] as string[];
  const titles = new Map<string, string>();
  if (ids.length) {
    const { data: recs } = await ctx.db.from("isf_documents").select("id, title, subartifact_code").in("id", ids);
    for (const r of recs ?? []) titles.set(r.id, `${r.title}${r.subartifact_code ? ` (${r.subartifact_code})` : ""}`);
  }
  return Response.json({
    session: { ...s, state: linkState(s) },
    requests: (requests.data ?? []).map((r) => ({ ...r, record_title: r.record_id ? titles.get(r.record_id) ?? null : null, response_record_title: r.response_record_id ? titles.get(r.response_record_id) ?? null : null })),
    activity: (activity.data ?? []).map((a) => ({ ...a, record_title: a.record_id ? titles.get(a.record_id) ?? "A record you cannot see" : null })),
  });
});

const reason = z.string().trim().min(3, "Give a reason of at least 3 characters").max(2000);
const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("end"), reason }).strict(),
  z.object({ action: z.literal("extend"), ends_at: z.string().datetime({ offset: true }), reason }).strict(),
  z.object({
    action: z.literal("answer"), request_id: uuid, response: z.string().trim().min(2, "Write an answer").max(4000),
    record_id: uuid.nullable().default(null), add_to_link: z.boolean().default(false), close: z.boolean().default(false),
  }).strict(),
]);

// Every change runs in an ISF database function (PI / ISF owner only, server time, ISF audit trail).
export const POST = handle(async (req: Request, { params }: { params: Promise<{ sessionId: string }> }) => {
  const ctx = await requireUser(req);
  const id = idParam((await params).sessionId);
  const b = await parseBody(req, schema);
  if (b.action === "answer") {
    const { data: r, error } = await ctx.db.from("isf_inspection_requests").select("session_id").eq("id", b.request_id).maybeSingle();
    if (error) throw isfDbError(error);
    if (!r || r.session_id !== id) throw notFound("That request is not part of this link");
  }
  const rpc = b.action === "answer"
    ? await ctx.db.rpc("isf_answer_inspection_request", { p_request: b.request_id, p_response: b.response, p_record: b.record_id, p_extend: b.add_to_link, p_close: b.close })
    : await ctx.db.rpc("isf_change_inspection", { p_session: id, p_action: b.action, p_ends_at: b.action === "extend" ? b.ends_at : null, p_reason: b.reason });
  if (rpc.error) throw isfDbError(rpc.error);
  return Response.json({ ok: true });
});
