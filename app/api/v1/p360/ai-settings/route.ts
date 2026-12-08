import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { handle, parseBody } from "@/lib/api/http";
import { p360DbError } from "@/lib/api/p360";

// Participant360 AI switch for the organisation (Part 56, D28): off until an Investigator or PI switches it on.
export const GET = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const { data, error } = await ctx.db.rpc("p360_ai_setting", { p_org: ctx.orgId });
  if (error) throw p360DbError(error);
  return Response.json(data);
});

const schema = z.object({
  on: z.boolean(),
  terms_confirmed: z.boolean().optional(),
  reason: z.string().trim().min(3, "Give a reason (at least 3 characters).").max(500),
});

export const PUT = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const body = await parseBody(req, schema);
  const { error } = await ctx.db.rpc("p360_set_ai_setting", { p_org: ctx.orgId, p_on: body.on, p_terms_confirmed: body.terms_confirmed ?? false, p_reason: body.reason });
  if (error) throw p360DbError(error);
  const { data } = await ctx.db.rpc("p360_ai_setting", { p_org: ctx.orgId });
  return Response.json(data);
});
