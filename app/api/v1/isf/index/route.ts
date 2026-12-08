import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { handle, invalidRequest, parseBody } from "@/lib/api/http";
import { ITEM_COLUMNS, buildTree, isfDbError, loadRm, uuid, type IndexItem } from "../_lib/isf";

// The study's ISF Index at a site (docs/isf/plan.md ISF-D04): the reference model tree with this study's placeholders.
// { index: null } when the ISF has not been started yet.
export const GET = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const url = new URL(req.url);
  const site = uuid.safeParse(url.searchParams.get("site_id"));
  const study = uuid.safeParse(url.searchParams.get("study_id"));
  if (!site.success || !study.success) throw invalidRequest("site_id and study_id are required");

  const { data: index, error } = await ctx.db.from("isf_indexes")
    .select("id, org_id, site_id, study_id, rm_version, started_at, started_by_email")
    .eq("site_id", site.data).eq("study_id", study.data).maybeSingle();
  if (error) throw isfDbError(error);
  if (!index) return Response.json({ index: null });

  const [rm, items] = await Promise.all([
    loadRm(ctx, index.rm_version),
    ctx.db.from("isf_index_items").select(ITEM_COLUMNS).eq("index_id", index.id).limit(5000),
  ]);
  if (items.error) throw isfDbError(items.error);
  const { data: version } = await ctx.db.from("isf_rm_versions").select("version, title").eq("version", index.rm_version).single();
  return Response.json({ index, model: version, ...buildTree(rm, items.data as IndexItem[]) });
});

const startSchema = z.object({ site_id: uuid, study_id: uuid }).strict();

// Start the study's ISF: one placeholder per subartifact of the current reference model. Repeat calls return the same index.
export const POST = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const body = await parseBody(req, startSchema);
  const { data, error } = await ctx.db.rpc("isf_start_index", { p_site_id: body.site_id, p_study_id: body.study_id });
  if (error) throw isfDbError(error);
  return Response.json({ index_id: data }, { status: 201 });
});
