// Part 38: shared by the public blog pages, the editor preview and the API.
import { Marked, type Tokens } from "marked";

export type BlogStatus = "draft" | "in_review" | "published";
export type BlogRole = "writer" | "editor";

export type BlogPost = {
  id: string;
  slug: string;
  title: string;
  summary: string;
  body_md: string;
  cover_image_url: string | null;
  tags: string[];
  status: BlogStatus;
  author_id: string;
  published_at: string | null;
  updated_at: string;
  created_at: string;
  row_version: number;
};

export type BlogAuthor = {
  id: string;
  email: string;
  display_name: string;
  title: string | null;
  bio: string | null;
  role: BlogRole;
  is_active: boolean;
};

export const STATUS_LABEL: Record<BlogStatus, string> = { draft: "Draft", in_review: "In review", published: "Published" };

export function slugify(text: string): string {
  return text.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80).replace(/-+$/, "");
}

export function readingMinutes(md: string): number {
  return Math.max(1, Math.round(md.split(/\s+/).filter(Boolean).length / 220));
}

export function formatDate(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "America/Chicago" });
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

/** Only web, mail and same-site links; anything else (javascript:, data:, …) is dropped. */
function safeUrl(href: string): string | null {
  const h = href.trim();
  if (/^(https?:|mailto:)/i.test(h) || /^(\/(?!\/)|#)/.test(h)) return h;
  return null;
}

// D6: raw HTML in the Markdown is shown as text; links and images are limited to safe URLs.
const md = new Marked({
  gfm: true,
  breaks: false,
  renderer: {
    html({ text }: Tokens.HTML | Tokens.Tag) {
      return escapeHtml(text);
    },
    link({ href, title, tokens }: Tokens.Link) {
      const inner = this.parser.parseInline(tokens);
      const url = safeUrl(href);
      if (!url) return inner;
      const external = /^https?:/i.test(url) && !/^https:\/\/(www\.)?trial360os\.com/i.test(url);
      return `<a href="${escapeHtml(url)}"${title ? ` title="${escapeHtml(title)}"` : ""}${external ? ' target="_blank" rel="noopener noreferrer"' : ""}>${inner}</a>`;
    },
    image({ href, title, text }: Tokens.Image) {
      const url = safeUrl(href);
      if (!url) return escapeHtml(text);
      return `<img src="${escapeHtml(url)}" alt="${escapeHtml(text)}"${title ? ` title="${escapeHtml(title)}"` : ""} loading="lazy" />`;
    },
  },
});

export function renderMarkdown(source: string): string {
  return md.parse(source, { async: false }) as string;
}

/** CSS for rendered post bodies (the one place a stylesheet is used: Markdown output has no style attributes). */
export const PROSE_CSS = `
[data-prose]{font-family:'IBM Plex Sans',system-ui,sans-serif;font-size:18px;line-height:1.75;color:#2B2A27}
[data-prose] h1,[data-prose] h2,[data-prose] h3{font-family:'Source Serif 4',Georgia,serif;font-weight:500;color:#141413;letter-spacing:-0.01em;line-height:1.25}
[data-prose] h1{font-size:34px;margin:48px 0 16px}[data-prose] h2{font-size:28px;margin:44px 0 14px}[data-prose] h3{font-size:22px;margin:32px 0 10px}
[data-prose] p{margin:0 0 22px}[data-prose] a{color:#C7460A;text-decoration:underline;text-underline-offset:3px}
[data-prose] ul,[data-prose] ol{margin:0 0 22px;padding-left:26px}[data-prose] ul{list-style:disc}[data-prose] ol{list-style:decimal}[data-prose] li::marker{color:#8A8D91}[data-prose] li{margin:6px 0}
[data-prose] blockquote{margin:28px 0;padding:4px 0 4px 22px;border-left:3px solid #F1590F;color:#57534E;font-family:'Source Serif 4',Georgia,serif;font-size:21px}
[data-prose] img{max-width:100%;height:auto;border-radius:10px;margin:12px 0;display:block}
[data-prose] code{font-family:'IBM Plex Mono',monospace;font-size:0.88em;background:#F1EFEA;padding:2px 6px;border-radius:5px}
[data-prose] pre{background:#1C1B19;color:#F5F3EE;padding:18px 20px;border-radius:10px;overflow-x:auto;font-size:14px;line-height:1.6}
[data-prose] pre code{background:none;padding:0;color:inherit}
[data-prose] hr{border:none;border-top:1px solid #E7E4DD;margin:40px 0}
[data-prose] table{border-collapse:collapse;width:100%;margin:0 0 22px;font-size:16px;display:block;overflow-x:auto}
[data-prose] th,[data-prose] td{border:1px solid #E7E4DD;padding:8px 12px;text-align:left}[data-prose] th{background:#F7F5F0;font-weight:600}
@media (max-width:640px){[data-prose]{font-size:17px}[data-prose] h2{font-size:24px}}
`;
