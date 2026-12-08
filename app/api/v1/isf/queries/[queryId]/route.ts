import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { idParam } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";
import { isfDbError } from "../../_lib/isf";

const text = z.string().trim().min(3, "At least 3 characters").max(4000);
const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("resolve"), response: text }).strict(),
  z.object({ action: z.literal("reopen"), reason: text }).strict(),
]);

// Resolve (with the answer) or reopen an ISF query.
export const POST = handle(async (req: Request, { params }: { params: Promise<{ queryId: string }> }) => {
  const ctx = await requireUser(req);
  const id = idParam((await params).queryId);
  const b = await parseBody(req, schema);
  const { error } = b.action === "resolve"
    ? await ctx.db.rpc("isf_resolve_query", { p_id: id, p_response: b.response })
    : await ctx.db.rpc("isf_reopen_query", { p_id: id, p_reason: b.reason });
  if (error) throw isfDbError(error);
  return Response.json({ ok: true });
});
