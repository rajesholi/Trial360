import { requireBlogAuthor } from "@/lib/api/auth";
import { dbError, idParam } from "@/lib/api/db";
import { handle } from "@/lib/api/http";

// Part 38 (D4): the saved versions of a post, newest first.
export const GET = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const ctx = await requireBlogAuthor(req);
  const id = idParam((await params).id);
  const { data, error } = await ctx.db.from("blog_post_revisions")
    .select("id, row_version, status, title, summary, body_md, created_at, changed_by_email")
    .eq("post_id", id).order("row_version", { ascending: false }).limit(200);
  if (error) throw dbError(error);
  return Response.json({ revisions: data ?? [] });
});
