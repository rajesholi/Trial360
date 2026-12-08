import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { idParam, reason } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";
import { rejectProposal } from "@/lib/api/trinity-agent";

// Part 63a: a person rejects a Trinity proposal, with a reason (kept with the proposal and audited).
export const POST = handle(async (req: Request, { params }: { params: Promise<{ proposalId: string }> }) => {
  const ctx = await requireUser(req);
  const id = idParam((await params).proposalId);
  const body = await parseBody(req, z.object({ reason }).strict());
  return Response.json(await rejectProposal(ctx, id, body.reason));
});
