import { requireBlogAuthor } from "@/lib/api/auth";
import { authorSchema, inviteAuthor } from "@/lib/api/blog";
import { dbError } from "@/lib/api/db";
import { conflict, forbidden, handle, parseBody } from "@/lib/api/http";

const COLUMNS = "id, email, display_name, title, bio, role, is_active";

export const GET = handle(async (req: Request) => {
  const ctx = await requireBlogAuthor(req);
  const { data, error } = await ctx.db.from("blog_authors").select(COLUMNS).order("display_name");
  if (error) throw dbError(error);
  return Response.json({ authors: data ?? [] });
});

// Part 38 (D2): an editor adds a writer or editor; they get an e-mail to set a password (or to sign in).
export const POST = handle(async (req: Request) => {
  const ctx = await requireBlogAuthor(req);
  if (ctx.blogRole !== "editor") throw forbidden("Only an editor can add authors");
  const b = await parseBody(req, authorSchema);
  const { data, error } = await ctx.db.from("blog_authors").insert([{ ...b, title: b.title || null }]).select(COLUMNS).single();
  if (error) {
    if (error.code === "23505") throw conflict(`${b.email} is already an author`);
    throw dbError(error);
  }
  const { data: me } = await ctx.db.from("blog_authors").select("display_name").eq("email", (ctx.user.email ?? "").toLowerCase()).maybeSingle();
  const emailed = await inviteAuthor(b.email, b.display_name, b.role, me?.display_name ?? ctx.user.email ?? "An editor", new URL(req.url).origin);
  return Response.json({ author: data, emailed }, { status: 201 });
});
