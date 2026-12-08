import { requireUser } from "@/lib/api/auth";
import { dbError } from "@/lib/api/db";
import { handle } from "@/lib/api/http";
import { canWork } from "@/lib/api/qc";

// The header task badge (Part 27, PLT-03): open tasks the user can act on, across all studies they can see, and how
// many of those are overdue. Read as the user, so tasks of hidden documents are not counted.
export const GET = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const { data, error } = await ctx.db.from("document_tasks").select("id, task_type, assignee_role, assignee_user, status, due_at")
    .eq("org_id", ctx.orgId).eq("status", "open").limit(2000);
  if (error) throw dbError(error);
  const mine = (data ?? []).filter((t) => canWork(ctx, t));
  const now = Date.now();
  return Response.json({ open: mine.length, overdue: mine.filter((t) => Date.parse(t.due_at) < now).length });
});
