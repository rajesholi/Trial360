# Part 38 — Trial360 Blog

Goal: the "Blog" link on the home page (trial360os.com/index.html) opens a real blog. The owner and team members write,
edit and publish posts from an editor; readers and search engines see published posts.

## Decisions

| # | Decision | Why |
|---|---|---|
| D1 | Posts live in Supabase (`blog_posts`), written in Markdown in an editor at `/blog/write`. Publishing needs no code push. | Owner's choice (2026-10-21). |
| D2 | Authors are listed in `blog_authors` (email, display name, title, role `writer` or `editor`). Platform admins (`admin_users`) are always editors. | Team members write without getting the admin portal (orgs, tokens, demo requests). |
| D3 | Writers create and edit their own drafts and send them for review. Editors edit any post, publish, unpublish and manage authors. | A public post speaks for a company that sells validated software; one person signs off what goes out. |
| D4 | Blog tables are platform content, not tenant data: no `org_id`, not in `audit_trail` (which is per organisation). They keep soft delete, server timestamps (`now()` in triggers), `row_version` and a `blog_post_revisions` history row on every save. | Marketing content is not GxP data, but the house rules on deletion and timestamps still hold. |
| D5 | Public pages `/blog` and `/blog/[slug]` render on the server (anon key, RLS shows only published posts), refreshed on publish with `revalidatePath`. Title, description and Open Graph tags per post; `app/sitemap.ts` and `app/robots.ts` added. | Posts should be found on Google. |
| D6 | Markdown is turned into HTML with `marked`; raw HTML in the Markdown is escaped, links get `rel="noopener"`. | No script injection, even from an author account. |
| D7 | Images: a public storage bucket `blog-images`; authors upload from the editor (PNG/JPEG/WebP/GIF, 5 MB) and the editor inserts the Markdown. | Posts need pictures; no third-party hosting. |
| D8 | Visual style follows the home page (Source Serif 4 headings, IBM Plex Sans body, orange accent, inline styles only). | One brand. |

## Changes

1. SQL `supabase/migrations/20261130000001_part38_blog.sql` (DEV first, then PROD):
   `blog_authors`, `blog_posts` (slug, title, summary, body_md, cover_image_url, tags, status draft/in_review/published,
   author_id, published_at, published_by, created/updated, row_version, soft delete), `blog_post_revisions`;
   helpers `blog_role()`; triggers for timestamps, row_version, revisions, publish rules; RLS; bucket `blog-images`.
   Seed: the owner as editor.
2. API `app/api/v1/blog/…`: posts list/create, post get/update (row_version), status change (submit/publish/unpublish),
   soft delete with reason, authors list/add/update (editors), image upload.
3. Pages: `app/blog/page.tsx`, `app/blog/[slug]/page.tsx`, `app/blog/write/page.tsx` (sign-in, post list, editor with
   live preview, authors panel), `lib/blog.ts` (Markdown, slug, reading time).
4. `public/index.html`: nav + footer "Blog" → `/blog`.
5. `app/sitemap.ts`, `app/robots.ts`.
6. Tests: unit (Markdown sanitising, slugs); integration (401, anon sees only published, writer cannot publish or edit
   others' posts, editor publishes, soft delete hides); e2e (write → submit → publish → visible on /blog).

## Not in this part
Comments, newsletter, RSS, scheduled publishing, categories pages.
