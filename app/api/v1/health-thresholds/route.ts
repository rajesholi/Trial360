import { z } from "zod";
import { requirePermission, requireUser } from "@/lib/api/auth";
import { dbError, loadStudy, reason } from "@/lib/api/db";
import { INDICATORS } from "@/lib/api/health";
import { handle, invalidRequest, parseBody } from "@/lib/api/http";
import { PERMISSIONS } from "@/lib/permissions";

// Health indicator thresholds (HLT-04): the defaults, the organisation's overrides and, with ?study_id=, that study's
// own overrides (Part 27), which win over the organisation's.
export const GET = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const studyParam = new URL(req.url).searchParams.get("study_id");
  const study = studyParam ? await loadStudy(ctx, studyParam) : null;
  const { data, error } = await ctx.db.from("health_thresholds").select("indicator, amber, red, study_id").eq("org_id", ctx.orgId);
  if (error) throw dbError(error);
  const org = new Map((data ?? []).filter((t) => !t.study_id).map((t) => [t.indicator, t]));
  const own = new Map((data ?? []).filter((t) => study && t.study_id === study.id).map((t) => [t.indicator, t]));
  return Response.json({
    can_edit: (PERMISSIONS.run_quality_checks as readonly string[]).includes(ctx.role),
    indicators: Object.entries(INDICATORS).map(([key, d]) => {
      const t = own.get(key) ?? org.get(key);
      return {
        key, label: d.label, unit: d.unit, direction: d.direction, default_amber: d.amber, default_red: d.red,
        amber: Number(t?.amber ?? d.amber), red: Number(t?.red ?? d.red), custom: !!t, scope: own.has(key) ? "study" : org.has(key) ? "organisation" : "default",
      };
    }),
  });
});

const schema = z.object({ indicator: z.string(), amber: z.number(), red: z.number(), study_id: z.string().uuid().nullish(), reason }).strict();

// Sets a threshold for the organisation, or for one study when study_id is given.
export const PUT = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "run_quality_checks");
  const body = await parseBody(req, schema);
  const d = INDICATORS[body.indicator];
  if (!d) throw invalidRequest("Unknown indicator");
  if (d.direction === "higher_better" ? body.red > body.amber : body.red < body.amber) {
    throw invalidRequest(d.direction === "higher_better" ? "Red must be at or below amber for this indicator" : "Red must be at or above amber for this indicator");
  }
  const study = body.study_id ? await loadStudy(ctx, body.study_id) : null;
  let q = ctx.db.from("health_thresholds").select("id").eq("org_id", ctx.orgId).eq("indicator", body.indicator);
  q = study ? q.eq("study_id", study.id) : q.is("study_id", null);
  const { data: existing } = await q.maybeSingle();
  const res = existing
    ? await ctx.db.from("health_thresholds").update({ amber: body.amber, red: body.red, change_reason: body.reason }).eq("id", existing.id).select("indicator, amber, red, study_id").single()
    : await ctx.db.from("health_thresholds").insert([{ org_id: ctx.orgId, indicator: body.indicator, amber: body.amber, red: body.red, study_id: study?.id ?? null, change_reason: body.reason }])
      .select("indicator, amber, red, study_id").single();
  if (res.error) throw dbError(res.error);
  return Response.json(res.data);
});
