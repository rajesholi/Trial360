import { requirePermission, requireUser } from "@/lib/api/auth";
import { dbError, idParam } from "@/lib/api/db";
import { handle } from "@/lib/api/http";
import { docTitle, people } from "@/lib/api/qc";

// Review tasks and queries of an oversight activity (OVS-04), with the document each one is about.
export const GET = handle(async (req: Request, { params }: { params: Promise<{ activityId: string }> }) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "view_gap_analysis");
  const id = idParam((await params).activityId);
  const [reviews, queries] = await Promise.all([
    ctx.db.from("oversight_reviews").select("*").eq("activity_id", id).order("created_at"),
    ctx.db.from("oversight_queries").select("*").eq("activity_id", id).order("raised_at"),
  ]);
  if (reviews.error) throw dbError(reviews.error);
  if (queries.error) throw dbError(queries.error);
  const ids = [...new Set((reviews.data ?? []).map((r) => r.document_id as string))];
  const docs = ids.length
    ? await ctx.db.from("documents").select("id, document_number, artifact_num, artifact_name, custom_file_name, status").in("id", ids)
    : { data: [], error: null };
  if (docs.error) throw dbError(docs.error);
  const doc = new Map((docs.data ?? []).map((d) => [d.id, { id: d.id, number: d.document_number, artifact_num: d.artifact_num, title: docTitle(d), status: d.status }]));
  const who = await people(ctx);
  const name = (u: string | null) => (u ? who.get(u)?.name ?? "Former member" : null);
  const now = Date.now();
  return Response.json({
    reviews: (reviews.data ?? []).map((r) => ({
      ...r, document: doc.get(r.document_id) ?? null, assignee_name: name(r.assignee), completed_by_name: name(r.completed_by),
      overdue: r.status === "open" && new Date(r.due_at).getTime() < now, mine: r.assignee === ctx.user.id,
    })),
    queries: (queries.data ?? []).map((q) => ({
      ...q, document: doc.get(q.document_id) ?? null, raised_by_name: name(q.raised_by), closed_by_name: name(q.closed_by),
    })),
  });
});
