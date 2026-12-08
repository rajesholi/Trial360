import { requirePermission, requireUser } from "@/lib/api/auth";
import { dbError, idParam, type StudyRef } from "@/lib/api/db";
import { handle, notFound } from "@/lib/api/http";
import { riskModel } from "@/lib/api/risk";

const CLASS_IMPACT: Record<string, number> = { Core: 3, Recommended: 2 };

// Risk impact and score of the document's artifact at its location (RSK-04, Part 29), from the same model as
// Risk & oversight; nothing is stored. Only for roles that can see risk.
export const GET = handle(async (req: Request, { params }: { params: Promise<{ documentId: string }> }) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "view_gap_analysis");
  const id = idParam((await params).documentId);
  const { data: doc, error } = await ctx.db.from("documents").select("id, org_id, study_id, artifact_num, study_country_id, study_site_id")
    .eq("id", id).is("deleted_at", null).maybeSingle();
  if (error) throw dbError(error);
  if (!doc) throw notFound();
  const { data: study, error: sErr } = await ctx.db.from("studies").select("id, study_id, org_id").eq("org_id", doc.org_id).eq("study_id", doc.study_id)
    .order("created_at").limit(1).maybeSingle();
  if (sErr) throw dbError(sErr);
  if (!study) throw notFound();
  const [model, cfg] = await Promise.all([
    riskModel(ctx, study as StudyRef),
    ctx.db.from("tmf_config").select("classification").eq("org_id", doc.org_id).eq("study_id", doc.study_id).eq("type", "artifact").eq("artifact_num", doc.artifact_num ?? "").maybeSingle(),
  ]);
  const classification = (cfg.data?.classification as string | null) ?? null;
  const key = `${doc.artifact_num ?? "Unclassified"}|${doc.study_site_id ?? ""}|${doc.study_country_id ?? ""}`;
  const inst = model.artifacts.find((a) => a.key === key);
  return Response.json({
    classification,
    impact: CLASS_IMPACT[classification ?? ""] ?? 1,
    score: inst?.score ?? 0,
    explanation: inst?.explanation ?? "No risk events for this artifact at this location.",
    factors: inst?.factors ?? [],
  });
});
