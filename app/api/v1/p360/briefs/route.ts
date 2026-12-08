import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { handle, invalidRequest, parseBody } from "@/lib/api/http";
import { p360DbError } from "@/lib/api/p360";
import { runModel } from "@/lib/api/ai";
import { enforceRateLimit } from "@/lib/api/ratelimit";
import { serviceClient } from "@/lib/api/service";
import { BRIEF_PROMPT_VERSION, briefCall, checkLines, hasForbiddenKey } from "@/lib/p360/brief";

const uuid = z.string().uuid();

// Site staff: AI pre-visit briefs for one participant (Part 56, D28, D29), newest first. GET ?participant=<uuid>
export const GET = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const id = new URL(req.url).searchParams.get("participant");
  if (!uuid.safeParse(id).success) throw invalidRequest("Invalid participant.");
  const { data, error } = await ctx.db.from("p360_ai_briefs")
    .select("id, model, prompt_version, lines, refs, dropped_lines, requested_by_email, created_at")
    .eq("participant_id", id!).order("created_at", { ascending: false }).limit(10);
  if (error) throw p360DbError(error);
  return Response.json({ briefs: data ?? [] });
});

const schema = z.object({ participant_id: z.string().uuid() });

// Make a new brief. The database decides access, whether AI is on, and exactly what the AI may see; the brief is
// stored with that input, the model and who asked. The AI only reads: nothing here writes participant data.
export const POST = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const body = await parseBody(req, schema);
  const { data, error } = await ctx.db.rpc("p360_brief_input", { p_participant: body.participant_id });
  if (error) throw p360DbError(error);
  const src = data as { input: unknown; refs: Record<string, unknown>; org_id: string; study_id: string };
  if (hasForbiddenKey(src.input)) throw new Error("p360 brief input holds a field that must not reach the AI");
  await enforceRateLimit(ctx.user.id, "ai", ctx.orgId);
  const { output, model } = await runModel(briefCall(src.input));
  const { lines, dropped } = checkLines(output, src.refs);
  const ins = await serviceClient().from("p360_ai_briefs").insert([{
    org_id: src.org_id, study_id: src.study_id, participant_id: body.participant_id, model, prompt_version: BRIEF_PROMPT_VERSION,
    input: src.input, refs: src.refs, lines, dropped_lines: dropped, requested_by: ctx.user.id, requested_by_email: ctx.user.email ?? null,
  }]).select("id, model, prompt_version, lines, refs, dropped_lines, requested_by_email, created_at").single();
  if (ins.error) throw new Error(`p360 brief not stored: ${ins.error.message}`);
  return Response.json({ brief: ins.data }, { status: 201 });
});
