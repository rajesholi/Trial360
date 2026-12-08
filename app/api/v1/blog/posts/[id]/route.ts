import { z } from "zod";
import { requireBlogAuthor } from "@/lib/api/auth";
import { POST_COLUMNS, refreshPublicPages, updateSchema } from "@/lib/api/blog";
import { dbError, idParam, reason, rowVersion, updateVersioned } from "@/lib/api/db";
import { conflict, forbidden, handle, notFound, parseBody } from "@/lib/api/http";
import type { BlogPost } from "@/lib/blog";

type Ctx = { params: Promise<{ id: string }> };

async function load(db: Awaited<ReturnType<typeof requireBlogAuthor>>["db"], id: string): Promise<BlogPost> {
  const { data, error } = await db.from("blog_posts").select(POST_COLUMNS).eq("id", id).is("deleted_at", null).maybeSingle();
  if (error) throw dbError(error);
  if (!data) throw notFound();
  return data as BlogPost;
}

export const GET = handle(async (req: Request, { params }: Ctx) => {
  const ctx = await requireBlogAuthor(req);
  return Response.json(await load(ctx.db, idParam((await params).id)));
});

// Edit, send for review (writer), publish or unpublish (editor). The database repeats every rule (blog_posts_guard).
export const PATCH = handle(async (req: Request, { params }: Ctx) => {
  const ctx = await requireBlogAuthor(req);
  const id = idParam((await params).id);
  const { row_version, ...patch } = await parseBody(req, updateSchema);
  const before = await load(ctx.db, id);

  if (ctx.blogRole === "writer") {
    const { data: me } = await ctx.db.rpc("blog_author_id");
    if (before.author_id !== me) throw forbidden("Writers edit only their own posts");
    if (before.status === "published") throw forbidden("A published post is changed by an editor");
    if (patch.status === "published") throw forbidden("Only an editor can publish");
    if (patch.author_id && patch.author_id !== before.author_id) throw forbidden("Only an editor can change the author");
  }

  let after: BlogPost;
  try {
    after = await updateVersioned<BlogPost>(ctx, "blog_posts", { id }, row_version, patch);
  } catch (e) {
    if ((e as { code?: string }).code === "conflict" && patch.slug && patch.slug !== before.slug && /already exists/.test((e as Error).message)) {
      throw conflict(`Another post already uses the address /blog/${patch.slug}`);
    }
    throw e;
  }
  if (before.status === "published" || after.status === "published") refreshPublicPages([before.slug, after.slug]);
  return Response.json(after);
});

const deleteSchema = z.object({ row_version: rowVersion, reason }).strict();

// Soft delete (editors): the post leaves the blog and the editor's list; it and its revisions stay in the database.
export const DELETE = handle(async (req: Request, { params }: Ctx) => {
  const ctx = await requireBlogAuthor(req);
  if (ctx.blogRole !== "editor") throw forbidden("Only an editor can delete a post");
  const id = idParam((await params).id);
  const b = await parseBody(req, deleteSchema);
  const before = await load(ctx.db, id);
  // No RETURNING: a deleted row is no longer readable, so the count tells whether the version matched.
  const { error, count } = await ctx.db.from("blog_posts")
    .update({ deleted_at: new Date().toISOString(), deletion_reason: b.reason }, { count: "exact" })
    .eq("id", id).eq("row_version", b.row_version);
  if (error) throw dbError(error);
  if (!count) throw conflict("This post was changed by someone else. Reload it and try again.");
  if (before.status === "published") refreshPublicPages([before.slug]);
  return Response.json({ deleted: true });
});
