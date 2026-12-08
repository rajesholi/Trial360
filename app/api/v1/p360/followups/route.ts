import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { handle, invalidRequest, parseBody } from "@/lib/api/http";
import { p360DbError } from "@/lib/api/p360";

// Site staff: Participant360 follow-up (Part 48). GET ?study=<uuid>: the organisation's studies, the participant
// overview with flags, the "at risk" level (Part 55) and the missed-entry queue (windows are marked missed by the database every 15 minutes).
export const GET = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const studyId = new URL(req.url).searchParams.get("study");
  const [{ data: canEdit }, { data: canReview }, studies] = await Promise.all([
    ctx.db.rpc("p360_library_can_edit", { p_org: ctx.orgId }),
    ctx.db.rpc("p360_library_can_publish", { p_org: ctx.orgId }),
    ctx.db.from("studies").select("id, study_id, protocol").eq("org_id", ctx.orgId).order("study_id"),
  ]);
  if (studies.error) throw p360DbError(studies.error);
  const base = { can_follow_up: !!canEdit, can_review: !!canReview, studies: studies.data ?? [] };
  if (!studyId) return Response.json({ ...base, participants: [], queue: [] });
  if (!z.string().uuid().safeParse(studyId).success) throw invalidRequest("Invalid study.");

  const [overview, queue, risk] = await Promise.all([
    ctx.db.rpc("p360_followup_overview", { p_study: studyId }),
    ctx.db.rpc("p360_followup_queue", { p_study: studyId }),
    ctx.db.rpc("p360_risk", { p_study: studyId }),
  ]);
  if (overview.error) throw p360DbError(overview.error);
  if (queue.error) throw p360DbError(queue.error);
  if (risk.error) throw p360DbError(risk.error);
  // Part 55: "at risk" level and reasons from rules (D30), joined onto each participant row.
  const byId = new Map((risk.data ?? []).map((r: { participant_id: string }) => [r.participant_id, r]));
  const participants = (overview.data ?? []).map((p: { participant_id: string }) => {
    const r = byId.get(p.participant_id) as { score: number; level: string; reasons: unknown[] } | undefined;
    return { ...p, risk_score: r?.score ?? 0, risk_level: r?.level ?? "none", risk_reasons: r?.reasons ?? [] };
  });
  return Response.json({ ...base, participants, queue: queue.data ?? [] });
});

const schema = z.object({
  activity_id: z.string().uuid(),
  reason: z.enum(["forgot", "technical", "unwell", "withdrew", "other"]),
  contact_method: z.enum(["phone", "email", "text", "visit", "unreachable"]),
  note: z.string().trim().max(2000).optional(),
});

// Record why an entry was missed and how the participant was contacted (Coordinator, Investigator, PI).
export const POST = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const body = await parseBody(req, schema);
  const { data, error } = await ctx.db.rpc("p360_record_followup", {
    p_activity: body.activity_id, p_reason: body.reason, p_method: body.contact_method, p_note: body.note ?? null,
  });
  if (error) throw p360DbError(error);
  return Response.json({ ok: true, id: data }, { status: 201 });
});
