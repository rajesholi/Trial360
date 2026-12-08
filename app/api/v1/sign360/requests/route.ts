import { requirePermission, requireSigner, requireUser } from "@/lib/api/auth";
import { handle, parseBody } from "@/lib/api/http";
import { createRequest, createSchema, listRequests } from "@/lib/api/sign360";

// Part 37a — standalone Sign360. GET ?box=inbox (asked to sign) | sent | all: every request the caller may see, from any
// study or none. Signers outside any organisation see only their own requests (RLS).
export const GET = handle(async (req: Request) => {
  const ctx = await requireSigner(req);
  const box = new URL(req.url).searchParams.get("box");
  return Response.json(await listRequests(ctx, { box: box === "sent" || box === "all" ? box : "inbox" }));
});

// Creates a request for the caller's organisation, optionally linked to a study (D181). Senders need a role that may
// upload documents (D182).
export const POST = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "upload_document");
  const b = await parseBody(req, createSchema);
  return Response.json(await createRequest(ctx, b, new URL(req.url).origin), { status: 201 });
});
