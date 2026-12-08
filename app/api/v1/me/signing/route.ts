import { z } from "zod";
import { requireSigner } from "@/lib/api/auth";
import { handle, parseBody } from "@/lib/api/http";
import { confirmSigningIdentity, signingState } from "@/lib/api/signing";

const schema = z.object({
  email: z.string().trim().min(3).max(320),
  password: z.string().min(1, "Enter your password").max(200),
  acknowledge: z.boolean().default(false),
}).strict();

// Part 32e (D143, D144): whether the signed-in user has accepted the electronic signature statement and confirmed
// their user ID in this session.
export const GET = handle(async (req: Request) => {
  const ctx = await requireSigner(req);
  return Response.json(await signingState(ctx));
});

// Confirms user ID + password for this session (and records the statement acceptance the first time).
export const POST = handle(async (req: Request) => {
  const ctx = await requireSigner(req);
  const b = await parseBody(req, schema);
  return Response.json(await confirmSigningIdentity(ctx, b.email, b.password, b.acknowledge));
});
