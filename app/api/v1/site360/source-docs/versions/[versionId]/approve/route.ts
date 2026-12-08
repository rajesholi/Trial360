import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { idParam } from "@/lib/api/db";
import { ApiError, forbidden, handle, parseBody } from "@/lib/api/http";
import { site360DbError } from "@/lib/api/site360";
import { loadVersion } from "@/lib/api/sourceDocs";
import { isfReauthenticate } from "@/app/api/v1/isf/_lib/isf";
import { parseContent } from "@/lib/site360/sourceDocs";

// Part 68b: the study's PI approves the draft they saw (row_version), with a password re-check. Approval rules are
// checked first (every visit has assessments, every assessment has fields, every AI item checked by a person). The
// database checks the PI again, consumes the single-use proof, retires the older approved version and audits it.
const schema = z.object({ row_version: z.number().int().min(1), password: z.string().min(1, "Enter your password").max(200) }).strict();

export const POST = handle(async (req: Request, { params }: { params: Promise<{ versionId: string }> }) => {
  const ctx = await requireUser(req);
  const id = idParam((await params).versionId);
  const body = await parseBody(req, schema);
  const v = await loadVersion(ctx, id);
  const { data: isPi, error: piErr } = await ctx.db.rpc("site360_is_study_pi", { p_org: ctx.orgId, p_study: v.study_id });
  if (piErr) throw site360DbError(piErr);
  if (isPi !== true) throw forbidden("Only the study's PI can approve source documents");
  const { problems } = parseContent(v.content, true);
  if (problems.length) throw new ApiError("invalid_request", `Fix these before approval: ${problems.slice(0, 5).join("; ")}${problems.length > 5 ? ` (and ${problems.length - 5} more)` : ""}`, { problems });

  const proof = await isfReauthenticate(ctx, body.password, "source_docs_approve", { orgId: v.org_id, siteId: v.site_id, studyId: v.study_id });
  const { data, error } = await ctx.db.rpc("site360_vp_approve", { p_version: id, p_row_version: body.row_version, p_proof: proof });
  if (error) throw site360DbError(error);
  return Response.json(data);
});
