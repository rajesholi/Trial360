import { preQcFlags, summarise } from "@/lib/api/ai";
import { requirePermission, requireUser } from "@/lib/api/auth";
import { dbError, idParam } from "@/lib/api/db";
import { handle } from "@/lib/api/http";

export const maxDuration = 120;

// AI-05: a short summary of the document for the viewer, stored as a recommendation with its
// evidence; reused for the same file version. VWR-04 (Part 29): returned with the AI pre-QC flags for
// the file and the key metadata it summarises, so the panel shows them together.
export const POST = handle(async (req: Request, { params }: { params: Promise<{ documentId: string }> }) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "view_document");
  const id = idParam((await params).documentId);
  const rec = await summarise(ctx, id);
  const { data: doc, error } = await ctx.db.from("documents").select("artifact_num, artifact_name, status, version, effective_date, owner, file_hash")
    .eq("id", id).maybeSingle();
  if (error) throw dbError(error);
  return Response.json({
    ...rec,
    qc_flags: await preQcFlags(ctx, id, doc?.file_hash ?? null),
    metadata: doc ? { artifact: `${doc.artifact_num} ${doc.artifact_name ?? ""}`.trim(), status: doc.status === "Approved" ? "Final" : doc.status,
      version: doc.version || null, effective_date: doc.effective_date || null, owner: doc.owner || null } : null,
  });
});
