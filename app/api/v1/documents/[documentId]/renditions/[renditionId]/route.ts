import { writeAudit } from "@/lib/api/audit";
import { requirePermission, requireUser } from "@/lib/api/auth";
import { dbError, idParam } from "@/lib/api/db";
import { handle, notFound } from "@/lib/api/http";
import { serviceClient } from "@/lib/api/service";

const LINK_SECONDS = 60;

// Short-lived download link for a derived file. The rendition row is read as the user (RLS: only someone who can see
// the document gets it); the link is then signed by the server. Every download is audited (VWR-02).
export const POST = handle(async (req: Request, { params }: { params: Promise<{ documentId: string; renditionId: string }> }) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "view_document");
  const p = await params;
  const docId = idParam(p.documentId), id = idParam(p.renditionId);
  const { data: r, error } = await ctx.db.from("document_renditions").select("id, kind, status, file_path, documents(study_id, file_name, custom_file_name)")
    .eq("id", id).eq("document_id", docId).maybeSingle();
  if (error) throw dbError(error);
  if (!r || r.status !== "done" || !r.file_path) throw notFound();
  const d = r.documents as unknown as { study_id: string; file_name: string | null; custom_file_name: string | null };
  const base = (d.custom_file_name || d.file_name || "document").replace(/\.[^.]+$/, "");
  const name = r.kind === "pdf_rendition" ? `${base} (PDF rendition).pdf` : `${base} (OCR text).txt`;
  const { data: signed } = await serviceClient().storage.from("Documents").createSignedUrl(r.file_path, LINK_SECONDS, { download: name });
  if (!signed) throw notFound("The derived file could not be found");
  await writeAudit(ctx, { action: "Derived file downloaded", studyId: d.study_id, documentId: docId, documentName: base, field: r.kind, newValue: name });
  return Response.json({ url: signed.signedUrl, expires_in: LINK_SECONDS, file_name: name });
});
