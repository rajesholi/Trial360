// Part 38 (D5): reads for the public blog pages. Uses the anon key, so row-level security returns only published,
// not-deleted posts; author e-mails are never read (blog_bylines gives public fields only).
import { createClient } from "@supabase/supabase-js";
import type { BlogPost } from "./blog";

import { SITE_URL } from "./siteUrl";
export { SITE_URL };

export type Byline = { id: string; display_name: string; title: string | null; bio: string | null };
export type PublicPost = Omit<BlogPost, "status" | "row_version" | "created_at"> & { author: Byline | null };

const COLUMNS = "id, slug, title, summary, body_md, cover_image_url, tags, author_id, published_at, updated_at";

function anon() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function bylines(db: ReturnType<typeof anon>): Promise<Map<string, Byline>> {
  const { data } = await db.rpc("blog_bylines");
  return new Map(((data ?? []) as Byline[]).map((b) => [b.id, b]));
}

export async function publishedPosts(): Promise<PublicPost[]> {
  const db = anon();
  const [{ data, error }, authors] = await Promise.all([
    db.from("blog_posts").select(COLUMNS).eq("status", "published").is("deleted_at", null).order("published_at", { ascending: false }).limit(200),
    bylines(db),
  ]);
  if (error) throw new Error(`Blog posts could not be loaded: ${error.message}`);
  return (data ?? []).map((p) => ({ ...(p as Omit<PublicPost, "author">), author: authors.get(p.author_id) ?? null }));
}

export async function publishedPost(slug: string): Promise<PublicPost | null> {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return null;
  const db = anon();
  const [{ data, error }, authors] = await Promise.all([
    db.from("blog_posts").select(COLUMNS).eq("slug", slug).eq("status", "published").is("deleted_at", null).maybeSingle(),
    bylines(db),
  ]);
  if (error) throw new Error(`Blog post could not be loaded: ${error.message}`);
  return data ? { ...(data as Omit<PublicPost, "author">), author: authors.get(data.author_id) ?? null } : null;
}
