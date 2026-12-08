// Part 38: server helpers for the blog API (docs/part38-plan.md).
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { emailLayout, escapeHtml, sendEmail } from "@/lib/email";
import { serviceClient } from "./service";

export const POST_COLUMNS = "id, slug, title, summary, body_md, cover_image_url, tags, status, author_id, published_at, updated_at, created_at, row_version";

const slug = z.string().trim().min(1).max(120).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use lowercase letters, numbers and dashes");
const fields = {
  title: z.string().trim().min(3, "Give the post a title").max(200),
  summary: z.string().trim().max(400),
  body_md: z.string().max(200000),
  cover_image_url: z.string().trim().url().startsWith("https://").max(1000).nullable(),
  tags: z.array(z.string().trim().min(1).max(40)).max(10),
};

export const createSchema = z.object({ ...fields, slug: slug.optional(), summary: fields.summary.default(""), body_md: fields.body_md.default(""),
  cover_image_url: fields.cover_image_url.optional(), tags: fields.tags.default([]) }).strict();

export const updateSchema = z.object({
  row_version: z.number().int().positive(),
  slug: slug.optional(),
  title: fields.title.optional(),
  summary: fields.summary.optional(),
  body_md: fields.body_md.optional(),
  cover_image_url: fields.cover_image_url.optional(),
  tags: fields.tags.optional(),
  status: z.enum(["draft", "in_review", "published"]).optional(),
  author_id: z.string().uuid().optional(),
}).strict();

export const authorSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  display_name: z.string().trim().min(2).max(120),
  title: z.string().trim().max(160).optional(),
  role: z.enum(["writer", "editor"]),
}).strict();

export const authorUpdateSchema = z.object({
  display_name: z.string().trim().min(2).max(120).optional(),
  title: z.string().trim().max(160).nullable().optional(),
  bio: z.string().trim().max(1000).nullable().optional(),
  role: z.enum(["writer", "editor"]).optional(),
  is_active: z.boolean().optional(),
}).strict();

/** D5: refresh the public pages after anything readers can see has changed (best effort; they also refresh hourly). */
export function refreshPublicPages(slugs: (string | null | undefined)[]) {
  try {
    revalidatePath("/blog");
    revalidatePath("/sitemap.xml");
    for (const s of new Set(slugs)) if (s) revalidatePath(`/blog/${s}`);
  } catch {
    // Outside a Next.js request (tests, scripts) there is no cache to refresh.
  }
}

/**
 * A new author gets an account (unconfirmed, no password) if they have none, and an e-mail with a single-use link to
 * choose a password. Someone who already has an account is told to sign in at /blog/write.
 */
export async function inviteAuthor(email: string, name: string, role: "writer" | "editor", invitedBy: string, origin: string): Promise<boolean> {
  const svc = serviceClient();
  const { data: existing, error } = await svc.rpc("sign360_user_by_email", { p_email: email });
  if (error) throw new Error(`Account lookup failed: ${error.message}`);
  const what = role === "editor" ? "write, review and publish posts" : "write posts and send them for review";
  const intro = `<p style="color:#374151;font-size:14px">${escapeHtml(invitedBy)} added you as a ${role} on the Trial360 blog. You can ${what}.</p>`;

  if (existing) {
    return sendEmail(email, "You can now write for the Trial360 blog", emailLayout("Welcome to the Trial360 blog",
      `${intro}<p><a href="${origin}/blog/write" style="background:#F97316;color:#fff;padding:10px 20px;border-radius:8px;text-decoration:none;font-weight:700;display:inline-block">Open the blog editor</a></p>
       <p style="color:#6b7280;font-size:12px">Sign in with your existing Trial360 password.</p>`));
  }

  const { error: cErr } = await svc.auth.admin.createUser({ email, email_confirm: false, user_metadata: { full_name: name, blog_invited: true } });
  if (cErr && !/already/i.test(cErr.message)) throw new Error(`Could not prepare an account for ${email}: ${cErr.message}`);
  const { data, error: lErr } = await svc.auth.admin.generateLink({ type: "recovery", email, options: { redirectTo: `${origin}/platform/reset-password?app=blog` } });
  if (lErr || !data?.properties?.action_link) return false;
  return sendEmail(email, "Choose your Trial360 blog password", emailLayout("Welcome to the Trial360 blog",
    `${intro}<p><a href="${escapeHtml(data.properties.action_link)}" style="background:#F97316;color:#fff;padding:10px 20px;border-radius:8px;text-decoration:none;font-weight:700;display:inline-block">Choose your password</a></p>
     <p style="color:#6b7280;font-size:12px">The link works once and expires soon. Afterwards, sign in at ${escapeHtml(origin)}/blog/write. If it has expired, use “Forgot password?” there.</p>`));
}
