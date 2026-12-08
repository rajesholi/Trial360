import { requireUser } from "@/lib/api/auth";
import { dbError, loadStudy } from "@/lib/api/db";
import { handle } from "@/lib/api/http";

// Part 37a: members who may be asked to sign — the study's users with access (?study_id=…) or the organisation's
// active users. External signers are added by e-mail address instead.
export const GET = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const studyId = new URL(req.url).searchParams.get("study_id");
  const study = studyId ? await loadStudy(ctx, studyId) : null;
  const { data, error } = await ctx.db.rpc("sign360_signer_candidates", { p_study: study?.id ?? null });
  if (error) throw dbError(error);
  return Response.json(data ?? []);
});
