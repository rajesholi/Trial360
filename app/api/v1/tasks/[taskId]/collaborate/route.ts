import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { dbError, idParam } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";

const schema = z.object({ comment: z.string().trim().min(3, "Say what was done in the collaboration").max(2000) }).strict();

// Marks a Collaboration task done (Part 26, WFL-02). Not a QC decision: no signature. The database checks the
// assignee, writes the audit entry and opens the first QC step on the document's current file.
export const POST = handle(async (req: Request, { params }: { params: Promise<{ taskId: string }> }) => {
  const ctx = await requireUser(req);
  const id = idParam((await params).taskId);
  const body = await parseBody(req, schema);
  const { data, error } = await ctx.db.rpc("complete_collaboration_task", { p_task: id, p_comment: body.comment });
  if (error) throw dbError(error);
  return Response.json(data);
});
