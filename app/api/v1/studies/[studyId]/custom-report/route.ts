import { z } from "zod";
import { writeAudit } from "@/lib/api/audit";
import { requirePermission, requireUser } from "@/lib/api/auth";
import { loadStudy } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";
import { definitionSchema, evaluate, loadRows, reportSheets } from "@/lib/api/reportBuilder";
import { buildXlsx, xlsxResponse } from "@/lib/xlsx";

const PREVIEW_ROWS = 500;
const schema = z.object({
  name: z.string().trim().max(120).default("Custom report"),
  definition: definitionSchema,
  format: z.enum(["preview", "xlsx"]).default("preview"),
}).strict();

// Run a custom report on this study (RPT-05, Part 40), as the caller: preview (first 500 rows) or Excel. Exports are
// audited like the standard reports.
export const POST = handle(async (req: Request, { params }: { params: Promise<{ studyId: string }> }) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "view_document");
  const study = await loadStudy(ctx, (await params).studyId);
  const body = await parseBody(req, schema);
  const result = evaluate(body.definition, await loadRows(ctx, study, body.definition.source));
  if (body.format === "preview") {
    return Response.json({ columns: result.columns, rows: result.rows.slice(0, PREVIEW_ROWS), total: result.total, shown: Math.min(result.rows.length, PREVIEW_ROWS), grouped: !!body.definition.group_by });
  }
  const bytes = await buildXlsx(reportSheets(body.name, study, body.definition, result));
  await writeAudit(ctx, { action: "Custom report generated", studyId: study.study_id, field: "report", newValue: `${body.name} (${result.total} rows)` });
  const slug = body.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "custom-report";
  return xlsxResponse(bytes, `${study.study_id}-${slug}.xlsx`);
});
