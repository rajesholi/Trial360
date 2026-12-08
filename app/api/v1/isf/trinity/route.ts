import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { handle, parseBody } from "@/lib/api/http";
import { askTrinityOn, createIsfChat, listIsfChats, loadIsfScope } from "@/lib/api/isfTrinity";
import { aiAllowance } from "@/lib/api/trinity";
import { scopeFields, scopeFromQuery } from "./_scope";

// Part 67: Ask Trinity on the ISF. GET: is it on for this site, this month's allowance (no money), the user's chats.
export const GET = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const scope = await scopeFromQuery(ctx, req);
  const enabled = await askTrinityOn(ctx, scope.site_id);
  return Response.json({
    enabled,
    allowance: enabled ? await aiAllowance(ctx, scope.org_id) : null,
    chats: await listIsfChats(ctx, scope),
  });
});

// POST: start a new conversation (only when the site has switched Ask Trinity on).
export const POST = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const b = await parseBody(req, z.object(scopeFields).strict());
  const scope = await loadIsfScope(ctx, b.site_id, b.study_id);
  return Response.json(await createIsfChat(ctx, scope), { status: 201 });
});
