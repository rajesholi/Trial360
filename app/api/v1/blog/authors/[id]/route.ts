import { requireBlogAuthor } from "@/lib/api/auth";
import { authorUpdateSchema, refreshPublicPages } from "@/lib/api/blog";
import { dbError, idParam } from "@/lib/api/db";
import { forbidden, handle, invalidRequest, notFound, parseBody } from "@/lib/api/http";

// Part 38: editors change any author; an author changes their own name, title and bio. Authors are deactivated, never removed.
export const PATCH = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const ctx = await requireBlogAuthor(req);
  const id = idParam((await params).id);
  const b = await parseBody(req, authorUpdateSchema);
  const { data: me } = await ctx.db.rpc("blog_author_id");
  const own = me === id;
  if (ctx.blogRole !== "editor") {
    if (!own) throw forbidden("Only an editor can change other authors");
    if (b.role !== undefined || b.is_active !== undefined) throw forbidden("Only an editor can change roles");
  }
  if (own && (b.is_active === false || b.role === "writer")) throw invalidRequest("You cannot remove your own editor access. Ask another editor.");

  const { data, error } = await ctx.db.from("blog_authors").update(b).eq("id", id).select("id, email, display_name, title, bio, role, is_active").maybeSingle();
  if (error) throw dbError(error);
  if (!data) throw notFound();
  refreshPublicPages([]);
  return Response.json(data);
});
