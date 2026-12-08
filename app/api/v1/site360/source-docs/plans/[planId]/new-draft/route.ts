import { requireUser } from "@/lib/api/auth";
import { idParam } from "@/lib/api/db";
import { handle } from "@/lib/api/http";
import { site360DbError } from "@/lib/api/site360";

// Part 68b: a new draft copied from the latest approved (or retired) version, to make changes after approval.
export const POST = handle(async (req: Request, { params }: { params: Promise<{ planId: string }> }) => {
  const ctx = await requireUser(req);
  const id = idParam((await params).planId);
  const { data, error } = await ctx.db.rpc("site360_vp_new_draft", { p_plan: id });
  if (error) throw site360DbError(error);
  return Response.json(data, { status: 201 });
});
