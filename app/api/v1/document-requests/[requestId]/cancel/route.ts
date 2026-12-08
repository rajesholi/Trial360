import { z } from "zod";
import { requirePermission, requireUser } from "@/lib/api/auth";
import { idParam, reason } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";
import { cancelRequest } from "@/lib/api/documentRequests";

// Part 63b: cancel an open document request, with a reason (audited; the request and its items stay).
export const POST = handle(async (req: Request, { params }: { params: Promise<{ requestId: string }> }) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "edit_study");
  const id = idParam((await params).requestId);
  const body = await parseBody(req, z.object({ reason }).strict());
  return Response.json(await cancelRequest(ctx, id, body.reason));
});
