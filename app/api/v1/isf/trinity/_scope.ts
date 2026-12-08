// Part 67: the ISF a Trinity request is about (site + study), read from the query string or the body.
import { z } from "zod";
import type { RequestContext } from "@/lib/api/auth";
import { invalidRequest } from "@/lib/api/http";
import { loadIsfScope } from "@/lib/api/isfTrinity";

export const scopeFields = { site_id: z.string().uuid(), study_id: z.string().uuid() };
const scopeQuery = z.object(scopeFields);

export async function scopeFromQuery(ctx: RequestContext, req: Request) {
  const url = new URL(req.url);
  const parsed = scopeQuery.safeParse({ site_id: url.searchParams.get("site_id"), study_id: url.searchParams.get("study_id") });
  if (!parsed.success) throw invalidRequest("Give the site_id and study_id of the ISF");
  return loadIsfScope(ctx, parsed.data.site_id, parsed.data.study_id);
}
