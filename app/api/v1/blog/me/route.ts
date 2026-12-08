import { requireBlogAuthor } from "@/lib/api/auth";
import { handle } from "@/lib/api/http";

// Part 38: who is signed in to the blog editor, and as what.
export const GET = handle(async (req: Request) => {
  const ctx = await requireBlogAuthor(req);
  const { data: author } = await ctx.db.from("blog_authors").select("id, email, display_name, title, bio, role, is_active")
    .eq("email", (ctx.user.email ?? "").toLowerCase()).maybeSingle();
  return Response.json({ role: ctx.blogRole, author });
});
