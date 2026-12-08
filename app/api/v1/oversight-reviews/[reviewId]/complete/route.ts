import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { dbError, idParam } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";

const schema = z.object({ outcome: z.enum(["no_issue", "finding"]), comment: z.string().trim().max(4000).default("") }).strict();

// Records the review of one sampled document (OVS-04). A finding raises a query on the document.
// The assignee or a quality lead may record it; the database checks which and audits it.
export const POST = handle(async (req: Request, { params }: { params: Promise<{ reviewId: string }> }) => {
  const ctx = await requireUser(req);
  const id = idParam((await params).reviewId);
  const body = await parseBody(req, schema);
  const { error } = await ctx.db.rpc("complete_oversight_review", { p_review: id, p_outcome: body.outcome, p_comment: body.comment });
  if (error) throw dbError(error);
  return Response.json({ ok: true });
});
