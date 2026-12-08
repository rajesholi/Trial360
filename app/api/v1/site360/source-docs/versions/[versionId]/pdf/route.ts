import { requireUser } from "@/lib/api/auth";
import { idParam } from "@/lib/api/db";
import { handle, invalidRequest } from "@/lib/api/http";
import { loadVersion, safeFile, worksheetMeta } from "@/lib/api/sourceDocs";
import { buildWorksheets } from "@/lib/site360/sourceDocPdf";
import { isScheduleOnly, parseContent } from "@/lib/site360/sourceDocs";

// Part 68a/68b: the worksheets as a PDF (all visits, or ?visit=<key> for one). A draft, retired or discarded version
// carries a "not for use" watermark and footer; only an approved version prints clean.
export const maxDuration = 60;

export const GET = handle(async (req: Request, { params }: { params: Promise<{ versionId: string }> }) => {
  const ctx = await requireUser(req);
  const v = await loadVersion(ctx, idParam((await params).versionId));
  const visit = new URL(req.url).searchParams.get("visit");
  let content;
  try { content = parseContent(v.content).content; } catch (e) { throw invalidRequest((e as Error).message); }
  if (visit && !content.visits.some((x) => x.key === visit)) throw invalidRequest("That visit is not in this version");
  if (!content.visits.length) throw invalidRequest("Add a visit first");
  // Part 69b: a schedule-only version gives visit dates, not worksheets.
  if (isScheduleOnly(content)) throw invalidRequest("This version has no assessments, so there are no worksheets. Add assessments in a new draft to make them");
  const meta = await worksheetMeta(ctx, v);
  const bytes = await buildWorksheets(content, meta, visit ? [visit] : undefined);
  const which = visit ? content.visits.find((x) => x.key === visit)!.code : "all-visits";
  const name = `source-documents_${safeFile(meta.studyCode)}_v${v.version_no}${v.status === "approved" ? "" : "-DRAFT"}_${safeFile(which)}.pdf`;
  return new Response(Buffer.from(bytes), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" },
  });
});
