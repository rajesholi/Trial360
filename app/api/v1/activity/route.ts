import { requireUser } from "@/lib/api/auth";
import { dbError } from "@/lib/api/db";
import { handle } from "@/lib/api/http";

const KIND: Record<string, string> = { zip: "ZIP export", archive: "Archive package", transfer: "TMF transfer (eTMF-EMS)" };

// My activity (Part 24, PLT-04): the caller's background jobs across studies — exports, archive packages and
// imports — newest first. Read as the caller, so only jobs of studies they can still see are listed.
export const GET = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const since = new Date(Date.now() - 30 * 86400000).toISOString();
  const [exports, imports] = await Promise.all([
    ctx.db.from("export_jobs").select("id, kind, status, error, file_count, created_at, finished_at, expires_at, studies(id, study_id)")
      .eq("requested_by", ctx.user.id).gte("created_at", since).order("created_at", { ascending: false }).limit(100),
    ctx.db.from("import_batches").select("id, name, status, filed_count, created_at, accepted_at, studies(id, study_id)")
      .eq("created_by", ctx.user.id).gte("created_at", since).order("created_at", { ascending: false }).limit(100),
  ]);
  if (exports.error) throw dbError(exports.error);
  if (imports.error) throw dbError(imports.error);
  type S = { id: string; study_id: string } | null;
  const items = [
    ...(exports.data ?? []).map((j) => ({
      id: j.id, type: j.kind === "archive" ? "archive" : "export", label: KIND[j.kind as string] ?? j.kind,
      status: j.status, detail: j.error ?? (j.file_count != null ? `${j.file_count} file(s)` : null),
      study: (j.studies as unknown as S)?.study_id ?? null, study_uuid: (j.studies as unknown as S)?.id ?? null,
      created_at: j.created_at, finished_at: j.finished_at, expires_at: j.expires_at,
    })),
    ...(imports.data ?? []).map((b) => ({
      id: b.id, type: "import", label: `Import: ${b.name}`, status: b.status, detail: b.filed_count ? `${b.filed_count} filed` : null,
      study: (b.studies as unknown as S)?.study_id ?? null, study_uuid: (b.studies as unknown as S)?.id ?? null,
      created_at: b.created_at, finished_at: b.accepted_at, expires_at: null,
    })),
  ].sort((a, b) => b.created_at.localeCompare(a.created_at));
  return Response.json({ data: items });
});
