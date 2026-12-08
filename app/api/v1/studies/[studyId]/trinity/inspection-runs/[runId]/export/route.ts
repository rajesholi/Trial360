import { writeAudit } from "@/lib/api/audit";
import { requirePermission, requireUser } from "@/lib/api/auth";
import { idParam, loadStudy } from "@/lib/api/db";
import { handle } from "@/lib/api/http";
import { loadRun, type InspectionResult } from "@/lib/api/trinity";
import { buildXlsx, xlsxResponse } from "@/lib/xlsx";

// Excel copy of one stored inspection simulation, with its run ID and Trinity version (the model name stays internal). Audited.
export const GET = handle(async (req: Request, { params }: { params: Promise<{ studyId: string; runId: string }> }) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "view_document");
  const { studyId, runId } = await params;
  const study = await loadStudy(ctx, studyId);
  const run = await loadRun(ctx, study, idParam(runId));
  const results = (run.results ?? []) as InspectionResult[];
  const counts = (run.counts ?? {}) as Record<string, number>;

  const bytes = await buildXlsx([
    {
      name: "Summary",
      columns: ["Field", "Value"],
      rows: [
        ["Study", study.study_id], ["Run ID", run.id], ["Run at (UTC)", run.created_at],
        ["Score", run.score == null ? "No score" : `${run.score}/100`], ["How the score is counted", "(Pass + ½ Partial) ÷ questions judged Pass, Partial or Fail"],
        ["Pass", counts.pass ?? 0], ["Partial", counts.partial ?? 0], ["Fail", counts.fail ?? 0], ["Unable to verify", counts.unable ?? 0],
        ["Critical fails", counts.critical_fail ?? 0], ["Summary", run.summary ?? ""],
        ["Trinity version", run.prompt_version],
        ["Note", "AI simulation for preparation only. It is not an inspection outcome. Check each finding against the TMF."],
      ],
    },
    {
      name: "Questions",
      columns: ["#", "Severity", "Category", "Question", "Verdict", "Finding", "Evidence (artifacts)", "Regulation", "Corrective action", "Changed by rule"],
      rows: results.map((r, i) => [i + 1, r.severity, r.category, r.question_text, r.verdict, r.finding, r.evidence.join(", "), r.regulatory_ref, r.recommendation, r.adjusted ?? ""]),
    },
  ]);
  await writeAudit(ctx, { action: "Trinity inspection report downloaded", studyId: study.study_id, newValue: run.id });
  return xlsxResponse(bytes, `${study.study_id}-trinity-inspection-${run.created_at.slice(0, 10)}.xlsx`);
});
