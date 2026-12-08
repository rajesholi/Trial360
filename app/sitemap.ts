// Part 38 (D5): public pages and published blog posts for search engines.
import type { MetadataRoute } from "next";
import { publishedPosts, SITE_URL } from "@/lib/blogPublic";
import { TRIAL_CONDITIONS } from "@/lib/trialConditions";

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const posts = await publishedPosts().catch(() => []);
  return [
    { url: `${SITE_URL}/index.html`, changeFrequency: "monthly", priority: 1 },
    { url: `${SITE_URL}/trial360.html`, changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_URL}/trialfinder360.html`, changeFrequency: "weekly", priority: 0.8 },
    { url: `${SITE_URL}/trials`, changeFrequency: "monthly", priority: 0.7 },
    ...TRIAL_CONDITIONS.map((c) => ({ url: `${SITE_URL}/trials/${c.slug}`, changeFrequency: "daily" as const, priority: 0.6 })),
    { url: `${SITE_URL}/trust`, changeFrequency: "monthly", priority: 0.5 },
    { url: `${SITE_URL}/blog`, lastModified: posts[0]?.published_at ?? undefined, changeFrequency: "weekly", priority: 0.7 },
    ...posts.map((p) => ({ url: `${SITE_URL}/blog/${p.slug}`, lastModified: p.updated_at, changeFrequency: "monthly" as const, priority: 0.6 })),
  ];
}
