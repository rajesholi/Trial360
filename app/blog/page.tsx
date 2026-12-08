// Part 38 (D5): the public blog index. Rendered on the server, cached, refreshed when a post is published or changed.
// Layout (2026-11 restyle): warm hero with glass search and topic chips, featured newest post, glass card grid, dark band.
import type { Metadata } from "next";
import { formatDate, readingMinutes } from "@/lib/blog";
import { publishedPosts, SITE_URL } from "@/lib/blogPublic";
import { BlogBrowser, type Card } from "./BlogBrowser";
import { BlogChrome } from "./Chrome";

export const revalidate = 3600;

export const metadata: Metadata = {
  title: "Blog | Trial360 OS",
  description: "Notes on running clinical trials: TMF, site operations, inspection readiness, regulation and the people behind the research.",
  alternates: { canonical: `${SITE_URL}/blog` },
  openGraph: { type: "website", url: `${SITE_URL}/blog`, title: "Trial360 OS Blog", siteName: "Trial360 OS",
    description: "Notes on running clinical trials: TMF, site operations, inspection readiness and regulation." },
};

export default async function BlogIndex() {
  const posts = await publishedPosts();
  // Only what a card shows goes to the browser, not each post's full text.
  const cards: Card[] = posts.map((p) => ({
    id: p.id, slug: p.slug, title: p.title, summary: p.summary, tags: p.tags, cover: p.cover_image_url,
    date: formatDate(p.published_at), minutes: readingMinutes(p.body_md), author: p.author?.display_name ?? null,
  }));

  return (
    <BlogChrome band={{ title: "Run every trial from one validated workspace.", text: "TMF, sites, study start-up and electronic signatures, with the audit trail inspectors expect." }}>
      <BlogBrowser cards={cards} photo={{ src: "/images/blog-hero.webp", width: 976, height: 550 }} intro={
        <>
          <span className="bl-eyebrow">The Trial360 blog</span>
          <h1 className="bl-h1">Practical notes on <em>running clinical trials</em></h1>
          <p className="bl-sub">The TMF, site operations, inspection readiness and regulation, written by people who do the work.</p>
        </>
      } />
    </BlogChrome>
  );
}
