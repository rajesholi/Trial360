import { requireUser } from "@/lib/api/auth";
import { dbError, idParam, loadStudy } from "@/lib/api/db";
import { handle, notFound } from "@/lib/api/http";
import { serviceClient } from "@/lib/api/service";

const LINK_SECONDS = 60;

// Preview beside the indexing form (Part 24, IDX-01). The item is read as the caller (RLS decides); the
// short-lived link is then signed by the server, because files from email or templates have no uploader.
export const POST = handle(async (req: Request, { params }: { params: Promise<{ studyId: string; itemId: string }> }) => {
  const ctx = await requireUser(req);
  const p = await params;
  const study = await loadStudy(ctx, p.studyId);
  const { data: item, error } = await ctx.db.from("intake_items").select("file_path, file_name, file_type")
    .eq("id", idParam(p.itemId)).eq("study_id", study.id).maybeSingle();
  if (error) throw dbError(error);
  if (!item) throw notFound();
  const { data: signed } = await serviceClient().storage.from("Documents").createSignedUrl(item.file_path, LINK_SECONDS);
  if (!signed) throw notFound("The file could not be found in storage");
  return Response.json({ url: signed.signedUrl, expires_in: LINK_SECONDS, file_type: item.file_type, file_name: item.file_name });
});
