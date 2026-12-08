import { requireUser } from "@/lib/api/auth";
import { loadStudy } from "@/lib/api/db";
import { handle } from "@/lib/api/http";
import { loadStory } from "@/lib/api/story";

type Params = { params: Promise<{ studyId: string }> };

// Part 31 (D122): the study's story — countries, sites, events, evidence, issues and sequence checks.
export const GET = handle(async (req: Request, { params }: Params) => {
  const ctx = await requireUser(req);
  const study = await loadStudy(ctx, (await params).studyId);
  return Response.json(await loadStory(ctx.db, study));
});
