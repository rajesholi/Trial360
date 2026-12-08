import { requirePermission, requireUser } from "@/lib/api/auth";
import { loadStudy } from "@/lib/api/db";
import { handle } from "@/lib/api/http";
import { createChat, listChats } from "@/lib/api/trinity";

type P = { params: Promise<{ studyId: string }> };

// Trinity chats (Part 42b): working notes, private to the person who started them.
export const GET = handle(async (req: Request, { params }: P) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "view_document");
  const study = await loadStudy(ctx, (await params).studyId);
  return Response.json({ data: await listChats(ctx, study) });
});

export const POST = handle(async (req: Request, { params }: P) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "view_document");
  const study = await loadStudy(ctx, (await params).studyId);
  return Response.json(await createChat(ctx, study), { status: 201 });
});
