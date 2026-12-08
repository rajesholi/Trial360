import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { handle, invalidRequest, notFound, parseBody } from "@/lib/api/http";
import { site360DbError } from "@/lib/api/site360";
import { SOURCE_DOC_WRITERS, VERSION_COLUMNS, isfSourceRecords, siteForStudy, worksheetTarget } from "@/lib/api/sourceDocs";

// Part 68 (docs/part68-plan.md): the study's source documents at the caller's site. GET: the plan, its versions
// (newest first), filings into the ISF, what the caller may do, the ISF records to pick the protocol and CRF from,
// whether the ISF can take the worksheets and whether the AI draft is switched on. POST: start (empty draft v1).
const uuid = z.string().uuid();

export const GET = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const study = new URL(req.url).searchParams.get("study") ?? "";
  if (!uuid.safeParse(study).success) throw invalidRequest("Choose a study");
  const site = await siteForStudy(ctx, study);
  if (!site) throw notFound("That study is not one of this site's studies");

  const { data: plan, error } = await ctx.db.from("visit_plans").select("id, name, created_by_email, created_at")
    .eq("site_id", site.id).eq("study_id", study).is("deleted_at", null).maybeSingle();
  if (error) throw site360DbError(error);
  const [versions, filings, pi, isf, target, ai] = await Promise.all([
    plan ? ctx.db.from("visit_plan_versions").select(VERSION_COLUMNS).eq("plan_id", plan.id).order("version_no", { ascending: false }) : null,
    plan ? ctx.db.from("visit_plan_isf_filings").select("id, version_id, visit_key, isf_record_id, file_hash, filed_by_email, filed_at").eq("study_id", study).eq("site_id", site.id).order("filed_at", { ascending: false }) : null,
    ctx.db.rpc("site360_is_study_pi", { p_org: ctx.orgId, p_study: study }),
    isfSourceRecords(ctx, site.id, study),
    worksheetTarget(ctx, site.id, study),
    ctx.db.from("isf_ai_settings").select("*").eq("site_id", site.id).maybeSingle(),
  ]);
  if (versions?.error) throw site360DbError(versions.error);
  if (filings?.error) throw site360DbError(filings.error);
  const aiRow = ai.data as Record<string, unknown> | null;
  return Response.json({
    site: { id: site.id, name: site.name, code: site.code, pi: site.pi },
    plan: plan ?? null,
    versions: versions?.data ?? [],
    filings: filings?.data ?? [],
    can: { write: SOURCE_DOC_WRITERS.includes(ctx.role), approve: pi.data === true },
    isf: { ready: !!target.item, reason: target.reason, protocols: isf.protocols, crfs: isf.crfs },
    ai: { enabled: aiRow?.source_documents === true },
  });
});

const startSchema = z.object({ study: uuid, name: z.string().trim().min(2, "Give the source documents a name").max(200) }).strict();

export const POST = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const body = await parseBody(req, startSchema);
  const { data, error } = await ctx.db.rpc("site360_vp_start", { p_study: body.study, p_name: body.name });
  if (error) throw site360DbError(error);
  return Response.json(data, { status: 201 });
});
