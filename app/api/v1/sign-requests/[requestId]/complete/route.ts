import { requireSigner } from "@/lib/api/auth";
import { idParam } from "@/lib/api/db";
import { handle, invalidRequest } from "@/lib/api/http";
import { finalize, loadRequest } from "@/lib/api/sign360";

// Part 36a (D175): makes the signed copy again when it failed after the last signature. Only for a request every
// signer has signed; the sender or a signer may ask. Does nothing twice.
export const POST = handle(async (req: Request, { params }: { params: Promise<{ requestId: string }> }) => {
  const ctx = await requireSigner(req);
  const id = idParam((await params).requestId);
  const { request: r, signers } = await loadRequest(ctx, id);
  if (r.created_by !== ctx.user.id && !signers.some((s) => s.user_id === ctx.user.id)) throw invalidRequest("Only the sender or a signer can do this");
  if (r.status !== "in_progress" || signers.some((s) => s.status !== "signed")) throw invalidRequest("The signed copy is made only when every signer has signed");
  const { completed } = await finalize(id, new URL(req.url).origin);
  return Response.json({ completed, request: await loadRequest(ctx, id) });
});
