import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { idParam } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";
import { confirmProposal } from "@/lib/api/trinity-agent";

// Part 63a: a person confirms a Trinity proposal (optionally keeping fewer records or editing the message); the action
// then runs through the normal API as that person. A proposal can be confirmed once.
const schema = z.object({ records: z.array(z.string().uuid()).min(1).max(50).optional(), message: z.string().max(4000).nullable().optional() }).strict();

export const POST = handle(async (req: Request, { params }: { params: Promise<{ proposalId: string }> }) => {
  const ctx = await requireUser(req);
  const id = idParam((await params).proposalId);
  const body = await parseBody(req, schema);
  return Response.json(await confirmProposal(ctx, id, body));
});
