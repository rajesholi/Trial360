import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { handle, invalidRequest } from "@/lib/api/http";
import { p360DbError } from "@/lib/api/p360";

// Site staff: adaptive questionnaire scores of one participant (Part 60). GET ?participant=<uuid>
export const GET = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const id = new URL(req.url).searchParams.get("participant");
  if (!z.string().uuid().safeParse(id).success) throw invalidRequest("Invalid participant.");
  const { data, error } = await ctx.db.from("p360_cat_scores").select("response_id, engine, theta, se, t_score, items_asked, created_at").eq("participant_id", id!);
  if (error) throw p360DbError(error);
  return Response.json({ scores: data ?? [] });
});
