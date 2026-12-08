import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { handle, invalidRequest, parseBody } from "@/lib/api/http";
import { p360DbError } from "@/lib/api/p360";

const uuid = z.string().uuid();

// Part 58 (D33): personal reminder timing. GET ?study=<uuid>: the setting and the before/after completion check.
export const GET = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const study = new URL(req.url).searchParams.get("study");
  if (!uuid.safeParse(study).success) throw invalidRequest("Invalid study.");
  const { data, error } = await ctx.db.rpc("p360_personal_timing_check", { p_study: study });
  if (error) throw p360DbError(error);
  return Response.json(data);
});

const schema = z.object({ study_id: uuid, on: z.boolean(), reason: z.string().trim().min(3, "Give a reason (at least 3 characters).").max(500) });

// Investigator or PI: switch personal timing on or off (needs reminders on; audited).
export const PUT = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const b = await parseBody(req, schema);
  const { error } = await ctx.db.rpc("p360_set_personal_timing", { p_study: b.study_id, p_on: b.on, p_reason: b.reason });
  if (error) throw p360DbError(error);
  const { data, error: e2 } = await ctx.db.rpc("p360_personal_timing_check", { p_study: b.study_id });
  if (e2) throw p360DbError(e2);
  return Response.json(data);
});
