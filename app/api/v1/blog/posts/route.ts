import { requireBlogAuthor } from "@/lib/api/auth";
import { createSchema, POST_COLUMNS, refreshPublicPages } from "@/lib/api/blog";
import { dbError } from "@/lib/api/db";
import { conflict, handle, invalidRequest, parseBody } from "@/lib/api/http";
import { slugify } from "@/lib/blog";

// Part 38: every post an author can see (all, for editors and writers alike; writers edit only their own).
export const GET = handle(async (req: Request) => {
  const ctx = await requireBlogAuthor(req);
  const { data, error } = await ctx.db.from("blog_posts").select(POST_COLUMNS).is("deleted_at", null).order("updated_at", { ascending: false }).limit(500);
  if (error) throw dbError(error);
  return Response.json({ posts: data ?? [] });
});

// New posts start as drafts by the signed-in author (the database sets author, times and version).
export const POST = handle(async (req: Request) => {
  const ctx = await requireBlogAuthor(req);
  const b = await parseBody(req, createSchema);
  const slug = b.slug ?? slugify(b.title);
  if (!slug) throw invalidRequest("Give the post a title with letters or numbers");
  const { data, error } = await ctx.db.from("blog_posts")
    .insert([{ ...b, slug, cover_image_url: b.cover_image_url ?? null, status: "draft" }]).select(POST_COLUMNS).single();
  if (error) {
    if (error.code === "23505") throw conflict(`Another post already uses the address /blog/${slug}. Change the title or the address.`);
    throw dbError(error);
  }
  refreshPublicPages([]);
  return Response.json(data, { status: 201 });
});
