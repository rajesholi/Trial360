import { z } from "zod";
import { writeAudit } from "@/lib/api/audit";
import { requirePermission, requireUser } from "@/lib/api/auth";
import { dbError, idParam } from "@/lib/api/db";
import { gone, handle, invalidRequest, notFound } from "@/lib/api/http";
import { serviceClient } from "@/lib/api/service";

const LINK_SECONDS = 300;
const schema = z.object({ part: z.number().int().min(1).max(1000).optional() }).strict();

// A short-lived link to a finished export (EXP-04). Only someone who can see the job (RLS) gets one,
// only until the job expires, and every download is audited. Fix 11 (F11-D7): a package can have several parts;
// { part: n } picks one (default 1, so older clients still work) and each part's download is audited on its own.
export const POST = handle(async (req: Request, { params }: { params: Promise<{ jobId: string }> }) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "view_document");
  const id = idParam((await params).jobId);
  const raw = await req.text();
  let input: unknown = {};
  try { if (raw.trim()) input = JSON.parse(raw); } catch { throw invalidRequest("The request body is not valid JSON"); }
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw invalidRequest("part must be a whole number from 1");
  const partNo = parsed.data.part ?? 1;

  const { data: job, error } = await ctx.db.from("export_jobs").select("id, kind, status, file_path, file_hash, part_count, expires_at, study_id, studies(study_id)").eq("id", id).maybeSingle();
  if (error) throw dbError(error);
  if (!job) throw notFound();
  if (job.status !== "done" || !job.file_path) throw invalidRequest("This export is not ready");
  if (!job.expires_at || Date.parse(job.expires_at) <= Date.now()) throw gone("This export has expired. Start a new one.");
  const parts = (job.part_count as number | null) ?? 1;
  if (partNo > parts) throw notFound(`This package has ${parts} part${parts === 1 ? "" : "s"}`);

  // Packages made before Fix 11 have no part rows: part 1 is the job's own file.
  const { data: part, error: pErr } = await ctx.db.from("export_job_parts").select("file_path, file_hash, removed_at").eq("job_id", job.id).eq("part_no", partNo).maybeSingle();
  if (pErr) throw dbError(pErr);
  if (part?.removed_at) throw gone("This export has expired. Start a new one.");
  const path = (part?.file_path as string | undefined) ?? (partNo === 1 ? job.file_path : null);
  const hash = (part?.file_hash as string | undefined) ?? job.file_hash;
  if (!path) throw notFound("The export file could not be found");

  const studyCode = (job.studies as unknown as { study_id: string } | null)?.study_id ?? "study";
  const suffix = parts > 1 ? `-part${partNo}of${parts}` : "";
  const { data: signed } = await serviceClient().storage.from("exports").createSignedUrl(path, LINK_SECONDS, {
    download: `${studyCode.replace(/[^\w.-]/g, "_")}-${job.kind}-${job.id.slice(0, 8)}${suffix}.zip`,
  });
  if (!signed) throw notFound("The export file could not be found");
  await writeAudit(ctx, { action: "Export downloaded", studyId: studyCode, field: `export_job:${job.id}`,
    newValue: `${job.kind}${parts > 1 ? ` part ${partNo} of ${parts}` : ""} sha256 ${hash}` });
  return Response.json({ url: signed.signedUrl, expires_in: LINK_SECONDS, sha256: hash, part: partNo, parts });
});
