import { requireSigner } from "@/lib/api/auth";
import { idParam } from "@/lib/api/db";
import { handle } from "@/lib/api/http";
import { loadRequest } from "@/lib/api/sign360";

// Part 36a: one request with its signers, fields and event log.
export const GET = handle(async (req: Request, { params }: { params: Promise<{ requestId: string }> }) => {
  const ctx = await requireSigner(req);
  return Response.json(await loadRequest(ctx, idParam((await params).requestId)));
});
