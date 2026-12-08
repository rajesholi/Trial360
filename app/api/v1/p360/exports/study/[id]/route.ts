import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { handle, invalidRequest } from "@/lib/api/http";
import { p360DbError } from "@/lib/api/p360";
import { STUDY_COLUMNS, safeName, sha256, toCsv } from "@/lib/p360/exports";

type Params = { params: Promise<{ id: string }> };
const uuid = z.string().uuid();

// Part 53: the study's Participant360 data as one CSV, participant codes only (no names, emails, phones or free-text
// notes). Every export is audited with its row count and SHA-256.
export const GET = handle(async (req: Request, { params }: Params) => {
  const ctx = await requireUser(req);
  const { id } = await params;
  if (!uuid.safeParse(id).success) throw invalidRequest("Invalid study.");
  const { data, error } = await ctx.db.rpc("p360_study_export", { p_study: id });
  if (error) throw p360DbError(error);
  const rows = (data ?? []) as Record<string, unknown>[];
  const csv = toCsv(STUDY_COLUMNS, rows);
  const hash = sha256(csv);
  const log = await ctx.db.rpc("p360_log_export", { p_study: id, p_participant: null, p_kind: "study", p_rows: rows.length, p_sha256: hash });
  if (log.error) throw p360DbError(log.error);
  const { data: s } = await ctx.db.from("studies").select("study_id").eq("id", id).maybeSingle();
  const name = `participant360_${safeName(s?.study_id ?? "study")}_${new Date().toISOString().slice(0, 10)}.csv`;
  return new Response(csv, { headers: {
    "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`,
    "X-Content-SHA256": hash, "Access-Control-Expose-Headers": "X-Content-SHA256, Content-Disposition", "Cache-Control": "no-store",
  } });
});
