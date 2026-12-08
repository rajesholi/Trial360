import { requireUser } from "@/lib/api/auth";
import { dbError, idParam } from "@/lib/api/db";
import { handle, notFound } from "@/lib/api/http";
import { serviceClient } from "@/lib/api/service";

const LINK_SECONDS = 60;

// Short-lived link to a template file for anyone in the organisation (the row read below applies RLS).
export const POST = handle(async (req: Request, { params }: { params: Promise<{ templateId: string }> }) => {
  const ctx = await requireUser(req);
  const id = idParam((await params).templateId);
  const { data: t, error } = await ctx.db.from("document_templates").select("file_path, file_name").eq("id", id).maybeSingle();
  if (error) throw dbError(error);
  if (!t) throw notFound();
  const { data: signed } = await serviceClient().storage.from("Documents").createSignedUrl(t.file_path, LINK_SECONDS, { download: t.file_name });
  if (!signed) throw notFound("The template file could not be found");
  return Response.json({ url: signed.signedUrl, expires_in: LINK_SECONDS, file_name: t.file_name });
});
