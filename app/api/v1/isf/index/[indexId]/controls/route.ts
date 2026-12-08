import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { idParam } from "@/lib/api/db";
import { handle, notFound, parseBody } from "@/lib/api/http";
import { isfDbError, uuid } from "../../../_lib/isf";

// ISF controls (docs/isf/plan.md Phase 5): restricted sections, training before filing (ISF Plan 6), access review
// (ISF Plan 7.2). Reads as the user (RLS); every change runs in an ISF database function (rights, server time, audit).
export const GET = handle(async (req: Request, { params }: { params: Promise<{ indexId: string }> }) => {
  const ctx = await requireUser(req);
  const id = idParam((await params).indexId);
  const { data: index, error } = await ctx.db.from("isf_indexes").select("id, training_required, access_review_months, started_at").eq("id", id).maybeSingle();
  if (error) throw isfDbError(error);
  if (!index) throw notFound();
  const [restrictions, people, training, reviews] = await Promise.all([
    ctx.db.from("isf_restricted_sections").select("section_code, allowed_roles, is_active, updated_at, updated_by_email").eq("index_id", id).order("section_code"),
    ctx.db.rpc("isf_study_people", { p_index_id: id }),
    ctx.db.from("isf_training_records").select("id, user_id, user_email, topic, trained_on, valid_until, evidence_record_id, recorded_by_email, created_at, revoked_at, revoked_by_email, revoke_reason")
      .eq("index_id", id).order("trained_on", { ascending: false }).limit(500),
    ctx.db.from("isf_access_reviews").select("id, reviewed_by_email, reviewed_at, people, notes, next_due").eq("index_id", id).order("reviewed_at", { ascending: false }).limit(20),
  ]);
  for (const r of [restrictions, people, training, reviews]) if (r.error) throw isfDbError(r.error);
  const last = reviews.data?.[0];
  // Before any review, the first one is due an interval after the ISF was started.
  const start = new Date(index.started_at);
  start.setUTCMonth(start.getUTCMonth() + index.access_review_months);
  return Response.json({
    training_required: index.training_required, access_review_months: index.access_review_months,
    next_review_due: last?.next_due ?? start.toISOString().slice(0, 10),
    restrictions: restrictions.data, people: people.data, training: training.data, reviews: reviews.data,
  });
});

const reason = z.string().trim().min(3, "Give a reason of at least 3 characters").max(2000);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("restrict"), section_code: z.string().regex(/^ISF_\d{2}\.\d{2}$/), active: z.boolean(), roles: z.array(z.string().trim().min(1).max(60)).max(20).default([]), reason }).strict(),
  z.object({ action: z.literal("training_required"), required: z.boolean(), reason }).strict(),
  z.object({ action: z.literal("record_training"), user_id: uuid, topic: z.string().trim().min(3).max(300), trained_on: date, valid_until: date.nullable().default(null), evidence_record_id: uuid.nullable().default(null) }).strict(),
  z.object({ action: z.literal("revoke_training"), training_id: uuid, reason }).strict(),
  z.object({ action: z.literal("access_review"), notes: z.string().trim().min(10, "Write at least 10 characters").max(4000) }).strict(),
  z.object({ action: z.literal("review_interval"), months: z.number().int().min(1).max(24), reason }).strict(),
]);

export const POST = handle(async (req: Request, { params }: { params: Promise<{ indexId: string }> }) => {
  const ctx = await requireUser(req);
  const id = idParam((await params).indexId);
  const b = await parseBody(req, schema);
  const rpc = await (() => {
    switch (b.action) {
      case "restrict": return ctx.db.rpc("isf_set_section_restriction", { p_index_id: id, p_section_code: b.section_code, p_active: b.active, p_roles: b.roles, p_reason: b.reason });
      case "training_required": return ctx.db.rpc("isf_set_training_required", { p_index_id: id, p_required: b.required, p_reason: b.reason });
      case "record_training": return ctx.db.rpc("isf_record_training", { p_index_id: id, p_user: b.user_id, p_topic: b.topic, p_trained_on: b.trained_on, p_valid_until: b.valid_until, p_evidence_record: b.evidence_record_id });
      case "revoke_training": return ctx.db.rpc("isf_revoke_training", { p_training_id: b.training_id, p_reason: b.reason });
      case "access_review": return ctx.db.rpc("isf_record_access_review", { p_index_id: id, p_notes: b.notes });
      case "review_interval": return ctx.db.rpc("isf_set_access_review_months", { p_index_id: id, p_months: b.months, p_reason: b.reason });
    }
  })();
  if (rpc.error) throw isfDbError(rpc.error);
  return Response.json({ result: rpc.data ?? null });
});
