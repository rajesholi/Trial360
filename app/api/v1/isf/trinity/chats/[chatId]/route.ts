import { requireUser } from "@/lib/api/auth";
import { idParam } from "@/lib/api/db";
import { handle } from "@/lib/api/http";
import { loadIsfChat, removeIsfChat } from "@/lib/api/isfTrinity";
import { scopeFromQuery } from "../../_scope";

type P = { params: Promise<{ chatId: string }> };

// One of the user's own ISF Trinity conversations, with its messages and cited sources.
export const GET = handle(async (req: Request, { params }: P) => {
  const ctx = await requireUser(req);
  const scope = await scopeFromQuery(ctx, req);
  return Response.json(await loadIsfChat(ctx, scope, idParam((await params).chatId)));
});

// Remove it from the user's list (kept, soft deleted with a reason).
export const DELETE = handle(async (req: Request, { params }: P) => {
  const ctx = await requireUser(req);
  const scope = await scopeFromQuery(ctx, req);
  await removeIsfChat(ctx, scope, idParam((await params).chatId));
  return new Response(null, { status: 204 });
});
