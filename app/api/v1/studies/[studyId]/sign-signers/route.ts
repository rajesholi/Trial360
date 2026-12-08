import { requireUser } from "@/lib/api/auth";
import { dbError, loadStudy } from "@/lib/api/db";
import { handle } from "@/lib/api/http";

// Part 36a (D170): people who may be asked to sign in this study — active users of its organisation with access to it.
export const GET = handle(async (req: Request, { params }: { params: Promise<{ studyId: string }> }) => {
  const ctx = await requireUser(req);
  const study = await loadStudy(ctx, (await params).studyId);
  const { data, error } = await ctx.db.rpc("sign360_signer_candidates", { p_study: study.id });
  if (error) throw dbError(error);
  return Response.json(data ?? []);
});
