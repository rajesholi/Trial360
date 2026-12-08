import { randomUUID } from "node:crypto";
import { requireBlogAuthor } from "@/lib/api/auth";
import { handle, invalidRequest } from "@/lib/api/http";

const TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" };
const MAX_BYTES = 5 * 1024 * 1024;

/** Checks the first bytes, so a renamed file of another kind is refused. */
function sniff(b: Uint8Array): string | null {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return "image/gif";
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
  return null;
}

// Part 38 (D7): an author uploads a picture for a post; the response gives its public address.
export const POST = handle(async (req: Request) => {
  const ctx = await requireBlogAuthor(req);
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) throw invalidRequest("Choose an image to upload");
  if (file.size > MAX_BYTES) throw invalidRequest("The image is larger than 5 MB");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = sniff(bytes);
  if (!type) throw invalidRequest("Use a PNG, JPEG, WebP or GIF image");

  const now = new Date();
  const path = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}/${randomUUID()}.${TYPES[type]}`;
  const { error } = await ctx.db.storage.from("blog-images").upload(path, bytes, { contentType: type, upsert: false });
  if (error) throw new Error(`Image upload failed: ${error.message}`);
  const { data } = ctx.db.storage.from("blog-images").getPublicUrl(path);
  return Response.json({ url: data.publicUrl }, { status: 201 });
});
