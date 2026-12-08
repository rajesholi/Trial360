import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { dbError, loadStudy } from "@/lib/api/db";
import { handle, invalidRequest, parseBody } from "@/lib/api/http";
import { password, reauthenticate } from "@/lib/api/qc";

const schema = z.object({
  document_ids: z.array(z.string().uuid()).min(1).max(200),
  method: z.enum(["paper_scan", "electronic_conversion"]),
  source_description: z.string().trim().min(3).max(1000),
  source_location: z.string().trim().max(1000).optional(),
  checks: z.object({ page_count: z.boolean(), legible: z.boolean(), complete: z.boolean(), unaltered: z.boolean() }).strict(),
  password,
}).strict();

// Certifies a scanned batch (CCP-07, Part 30): one password entry, then every document is certified with its own
// signature, record and audit entry under the same rules as one document. All or nothing.
export const POST = handle(async (req: Request, { params }: { params: Promise<{ studyId: string }> }) => {
  const ctx = await requireUser(req);
  const study = await loadStudy(ctx, (await params).studyId);
  const body = await parseBody(req, schema);
  // Every selected document must belong to this study (and be visible to the caller).
  const { data: docs, error } = await ctx.db.from("documents").select("id").in("id", body.document_ids)
    .eq("org_id", study.org_id).eq("study_id", study.study_id).is("deleted_at", null);
  if (error) throw dbError(error);
  if ((docs ?? []).length !== new Set(body.document_ids).size) throw invalidRequest("Some selected documents are not in this study or no longer exist");
  const proof = await reauthenticate(ctx, body.password, "certified_copy", null);
  const { data, error: cErr } = await ctx.db.rpc("certify_documents", {
    p_documents: body.document_ids, p_method: body.method, p_source_description: body.source_description,
    p_source_location: body.source_location ?? null, p_checks: body.checks, p_reauth: proof,
  });
  if (cErr) throw dbError(cErr);
  return Response.json({ certified: data });
});
