import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { idParam } from "@/lib/api/db";
import { handle, invalidRequest, notFound, parseBody } from "@/lib/api/http";
import { isfDbError, isfReauthenticate, uuid } from "../../../_lib/isf";

const artifactCode = z.string().regex(/^ISF_\d{2}\.\d{2}\.\d{2}$/, "Use an artifact number such as ISF_05.02.01");
// Items by id, or every subartifact of whole artifacts (User Guide 3.3: mark an Artifact or a Subartifact).
const target = {
  item_ids: z.array(uuid).max(500).default([]),
  artifact_codes: z.array(artifactCode).max(200).default([]),
};
const text = (min: number, label: string) => z.string().trim().min(min, `${label} must be at least ${min} characters`).max(2000);

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("expected_count"), ...target, count: z.number().int().min(1).max(999), reason: text(3, "Reason") }).strict(),
  z.object({ action: z.literal("provided_by_sponsor"), ...target, provided: z.boolean(), reason: text(3, "Reason") }).strict(),
  z.object({ action: z.literal("propose_na"), ...target, rationale: text(10, "Rationale") }).strict(),
  z.object({ action: z.literal("decide_na"), ...target, approve: z.boolean(), comment: z.string().trim().max(2000).default(""), password: z.string().min(1, "Enter your password").max(200) }).strict(),
  z.object({ action: z.literal("make_applicable"), ...target, reason: text(3, "Reason") }).strict(),
  z.object({ action: z.literal("start_reassessment"), reason: text(3, "Reason") }).strict(),
  z.object({ action: z.literal("confirm_na"), ...target, comment: text(3, "Comment") }).strict(),
]);

// Changes to a study's ISF Index. Every change runs in an ISF database function that checks the caller's rights,
// stamps server time and actor, and writes the ISF audit trail.
export const POST = handle(async (req: Request, { params }: { params: Promise<{ indexId: string }> }) => {
  const ctx = await requireUser(req);
  const indexId = idParam((await params).indexId);
  const body = await parseBody(req, schema);

  const { data: index, error } = await ctx.db.from("isf_indexes").select("id, org_id, site_id, study_id").eq("id", indexId).maybeSingle();
  if (error) throw isfDbError(error);
  if (!index) throw notFound();

  if (body.action === "start_reassessment") {
    const { data, error: rpcErr } = await ctx.db.rpc("isf_flag_reassessment", { p_index_id: indexId, p_reason: body.reason });
    if (rpcErr) throw isfDbError(rpcErr);
    return Response.json({ changed: data });
  }

  let ids = [...body.item_ids];
  if (body.artifact_codes.length) {
    const { data: rows, error: rErr } = await ctx.db.from("isf_index_items").select("id")
      .eq("index_id", indexId).in("artifact_code", body.artifact_codes).limit(5000);
    if (rErr) throw isfDbError(rErr);
    ids.push(...(rows ?? []).map((r) => r.id as string));
  }
  ids = [...new Set(ids)];
  if (!ids.length) throw invalidRequest("Choose at least one item or artifact");

  let rpc;
  switch (body.action) {
    case "expected_count":
      rpc = await ctx.db.rpc("isf_set_expected_count", { p_index_id: indexId, p_items: ids, p_count: body.count, p_reason: body.reason });
      break;
    case "provided_by_sponsor":
      rpc = await ctx.db.rpc("isf_set_provided_by_sponsor", { p_index_id: indexId, p_items: ids, p_provided: body.provided, p_reason: body.reason });
      break;
    case "propose_na":
      rpc = await ctx.db.rpc("isf_propose_na", { p_index_id: indexId, p_items: ids, p_rationale: body.rationale });
      break;
    case "make_applicable":
      rpc = await ctx.db.rpc("isf_make_applicable", { p_index_id: indexId, p_items: ids, p_reason: body.reason });
      break;
    case "confirm_na":
      rpc = await ctx.db.rpc("isf_confirm_na", { p_index_id: indexId, p_items: ids, p_comment: body.comment });
      break;
    case "decide_na": {
      if (!body.approve && body.comment.length < 3) throw invalidRequest("Give a reason for rejecting (at least 3 characters)");
      const proof = await isfReauthenticate(ctx, body.password, "isf_na_decision", { orgId: index.org_id, siteId: index.site_id, studyId: index.study_id });
      rpc = await ctx.db.rpc("isf_decide_na", { p_index_id: indexId, p_items: ids, p_approve: body.approve, p_proof: proof, p_comment: body.comment });
      if (rpc.error) throw isfDbError(rpc.error);
      return Response.json({ signature_id: rpc.data, items: ids.length });
    }
  }
  if (rpc.error) throw isfDbError(rpc.error);
  return Response.json({ changed: rpc.data });
});
