// Part 38 (D5): one published post. Pages are rendered on first visit, cached, and refreshed on publish or edit.
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { formatDate, readingMinutes, renderMarkdown } from "@/lib/blog";
import { publishedPost, publishedPosts, SITE_URL } from "@/lib/blogPublic";
import { PostCard } from "../BlogBrowser";
import { BlogChrome, N } from "../Chrome";

export const revalidate = 3600;

export function generateStaticParams() {
  return [];
}

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const post = await publishedPost((await params).slug);
  if (!post) return { title: "Post not found | Trial360 OS" };
  const url = `${SITE_URL}/blog/${post.slug}`;
  return {
    title: `${post.title} | Trial360 OS`,
    description: post.summary || undefined,
    alternates: { canonical: url },
    authors: post.author ? [{ name: post.author.display_name }] : undefined,
    openGraph: { type: "article", url, title: post.title, description: post.summary || undefined, siteName: "Trial360 OS",
      publishedTime: post.published_at ?? undefined, modifiedTime: post.updated_at, tags: post.tags,
      images: post.cover_image_url ? [{ url: post.cover_image_url }] : undefined },
    twitter: { card: post.cover_image_url ? "summary_large_image" : "summary", title: post.title, description: post.summary || undefined },
  };
}

export default async function BlogPostPage({ params }: Props) {
  const post = await publishedPost((await params).slug);
  if (!post) notFound();
  const others = (await publishedPosts()).filter((p) => p.id !== post.id).slice(0, 3);
  const jsonLd = {
    "@context": "https://schema.org", "@type": "BlogPosting", headline: post.title, description: post.summary || undefined,
    datePublished: post.published_at, dateModified: post.updated_at, mainEntityOfPage: `${SITE_URL}/blog/${post.slug}`,
    image: post.cover_image_url || undefined, author: post.author ? { "@type": "Person", name: post.author.display_name } : undefined,
    publisher: { "@type": "Organization", name: "Trial360 OS", logo: { "@type": "ImageObject", url: `${SITE_URL}/trial360-mark.png` } },
  };

  const initials = (post.author?.display_name ?? "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("");

  return (
    <BlogChrome>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      <section className="bl-hero" style={{ paddingBottom: post.cover_image_url ? 140 : 56 }}>
        <div style={{ maxWidth: 820, margin: "0 auto", padding: "0 24px" }}>
          <Link href="/blog" className="bl-chip" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M15 18l-6-6 6-6" /></svg>
            All posts
          </Link>
          {post.tags.length > 0 && (
            <div className="bl-tags" style={{ marginTop: 26 }}>
              {post.tags.map((t) => <a key={t} className="bl-tag" href={`/blog?topic=${encodeURIComponent(t)}`}>{t}</a>)}
            </div>
          )}
          <h1 className="bl-h1" style={{ fontSize: "clamp(34px, 4.6vw, 54px)", marginTop: post.tags.length ? 6 : 26 }}>{post.title}</h1>
          {post.summary && <p className="bl-sub" style={{ fontSize: 19.5, maxWidth: 740 }}>{post.summary}</p>}
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 28, fontSize: 14.5, color: N.inkSoft, flexWrap: "wrap" }}>
            {post.author && (
              <>
                <span aria-hidden className="bl-glass" style={{ width: 42, height: 42, borderRadius: 999, display: "inline-grid", placeItems: "center", fontWeight: 800, fontSize: 14, color: N.orange }}>
                  <span style={{ position: "relative", zIndex: 1 }}>{initials || "T"}</span>
                </span>
                <span>
                  <span style={{ color: N.navy, fontWeight: 700 }}>{post.author.display_name}</span>
                  {post.author.title && <span>, {post.author.title}</span>}
                </span>
                <span aria-hidden>·</span>
              </>
            )}
            <time dateTime={post.published_at ?? undefined}>{formatDate(post.published_at)}</time>
            <span aria-hidden>·</span>
            <span>{readingMinutes(post.body_md)} min read</span>
          </div>
        </div>
      </section>

      <div className="bl-zone">
        {post.cover_image_url && (
          <div style={{ maxWidth: 1040, margin: "-104px auto 0", padding: "0 24px", position: "relative", zIndex: 1 }}>
            <div className="bl-glass" style={{ borderRadius: 28, padding: 10 }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={post.cover_image_url} alt="" style={{ width: "100%", borderRadius: 20, display: "block", position: "relative", zIndex: 1 }} />
            </div>
          </div>
        )}

        <article style={{ maxWidth: 760, margin: "0 auto", padding: "48px 24px 0" }}>
          <div data-prose="" dangerouslySetInnerHTML={{ __html: renderMarkdown(post.body_md) }} />

          {post.author?.bio && (
            <aside className="bl-glass" style={{ marginTop: 52, padding: "24px 26px", borderRadius: 24, display: "flex", gap: 18, alignItems: "flex-start" }}>
              <span aria-hidden style={{ position: "relative", zIndex: 1, flex: "none", width: 52, height: 52, borderRadius: 999, display: "grid", placeItems: "center",
                background: `linear-gradient(150deg, ${N.brand}, ${N.orange})`, color: "#fff", fontWeight: 800, fontSize: 17 }}>{initials || "T"}</span>
              <div style={{ position: "relative", zIndex: 1 }}>
                <div style={{ fontSize: 12.5, fontWeight: 800, letterSpacing: "0.06em", textTransform: "uppercase", color: N.faint, marginBottom: 4 }}>About the author</div>
                <div style={{ fontWeight: 700, fontSize: 17, color: N.navy, marginBottom: 6 }}>{post.author.display_name}{post.author.title ? `, ${post.author.title}` : ""}</div>
                <p style={{ color: N.inkSoft, fontSize: 15.5, lineHeight: 1.6 }}>{post.author.bio}</p>
              </div>
            </aside>
          )}
        </article>

        {others.length > 0 ? (
          <section className="bl-wrap" style={{ paddingTop: 80, paddingBottom: 96 }}>
            <span className="bl-eyebrow">Keep reading</span>
            <div className="bl-grid">
              {others.map((p) => (
                <PostCard key={p.id} c={{ id: p.id, slug: p.slug, title: p.title, summary: p.summary, tags: p.tags,
                  cover: p.cover_image_url, date: formatDate(p.published_at), minutes: readingMinutes(p.body_md), author: p.author?.display_name ?? null }} />
              ))}
            </div>
          </section>
        ) : <div aria-hidden style={{ height: 96 }} />}
      </div>
    </BlogChrome>
  );
}
