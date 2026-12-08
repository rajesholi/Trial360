import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { loadStudy } from "@/lib/api/db";
import { handle, invalidRequest } from "@/lib/api/http";
import { requirementHistory } from "@/lib/api/storyActions";

type Params = { params: Promise<{ studyId: string }> };
const ids = z.array(z.string().uuid()).max(10);

// Part 31: who linked, unlinked or expected each document of one event, and why (from the audit trail).
export const GET = handle(async (req: Request, { params }: Params) => {
  const ctx = await requireUser(req);
  const study = await loadStudy(ctx, (await params).studyId);
  const parsed = ids.safeParse((new URL(req.url).searchParams.get("placeholders") ?? "").split(",").filter(Boolean));
  if (!parsed.success) throw invalidRequest("placeholders must be up to 10 ids");
  return Response.json({ data: await requirementHistory(ctx, study.id, parsed.data) });
});
