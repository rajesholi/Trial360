import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { handle, invalidRequest } from "@/lib/api/http";
import { p360DbError } from "@/lib/api/p360";
import { certifiedCopyZip, safeName } from "@/lib/p360/exports";

type Params = { params: Promise<{ id: string }> };
const uuid = z.string().uuid();

// Part 53: certified copy of one participant's data (ZIP of CSVs + manifest with SHA-256 checksums). Read as the
// user (study access checked in the database); the ZIP's checksum is written to the participant's audit trail.
export const GET = handle(async (req: Request, { params }: Params) => {
  const ctx = await requireUser(req);
  const { id } = await params;
  if (!uuid.safeParse(id).success) throw invalidRequest("Invalid participant.");
  const { data, error } = await ctx.db.rpc("p360_participant_copy", { p_participant: id });
  if (error) throw p360DbError(error);
  const zip = await certifiedCopyZip(data);
  const log = await ctx.db.rpc("p360_log_export", { p_study: data.participant.study_id, p_participant: id, p_kind: "copy", p_rows: zip.rows, p_sha256: zip.sha256 });
  if (log.error) throw p360DbError(log.error);
  const name = `certified-copy_${safeName(data.participant.study)}_${safeName(data.participant.participant_code)}.zip`;
  return new Response(Buffer.from(zip.bytes), { headers: {
    "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${name}"`,
    "X-Content-SHA256": zip.sha256, "Access-Control-Expose-Headers": "X-Content-SHA256, Content-Disposition", "Cache-Control": "no-store",
  } });
});
