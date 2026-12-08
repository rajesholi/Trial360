import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { dbError } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";

// The signed-in user's notifications for the header bell (Part 27, PLT-03): the latest 30 and how many are unread.
export const GET = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const [list, unread] = await Promise.all([
    ctx.db.from("user_notifications").select("id, kind, title, body, panel, study_id, document_id, task_id, created_at, read_at")
      .order("created_at", { ascending: false }).limit(30),
    ctx.db.from("user_notifications").select("id", { count: "exact", head: true }).is("read_at", null),
  ]);
  if (list.error) throw dbError(list.error);
  if (unread.error) throw dbError(unread.error);
  return Response.json({ data: list.data ?? [], unread: unread.count ?? 0 });
});

const schema = z.object({ ids: z.array(z.string().uuid()).max(100).optional(), all: z.boolean().optional() }).strict();

// Marks notifications read (the time is stamped by the database). Only the user's own rows can change.
export const POST = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const body = await parseBody(req, schema);
  let q = ctx.db.from("user_notifications").update({ read_at: new Date().toISOString() }).is("read_at", null);
  if (!body.all) q = q.in("id", body.ids?.length ? body.ids : ["00000000-0000-0000-0000-000000000000"]);
  const { error } = await q;
  if (error) throw dbError(error);
  return Response.json({ ok: true });
});
