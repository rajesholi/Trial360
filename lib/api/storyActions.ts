// Part 31 (D125, D128): the story's only writes. Both go through the placeholder functions, which check
// study access and edit_study, record the reason and are audited by the placeholder trigger.
import { z } from "zod";
import { writeAudit } from "./audit";
import type { RequestContext } from "./auth";
import { dbError, reason, type StudyRef } from "./db";
import { notFound } from "./http";

export const requirementSchema = z.object({
  step: z.string().trim().min(1).max(40),
  artifact_num: z.string().regex(/^\d\d\.\d\d\.\d\d$/, "Use an artifact number like 05.02.12"),
  study_country_id: z.string().uuid(),
  study_site_id: z.string().uuid().nullish(),
});
export const linkSchema = requirementSchema.extend({ document_id: z.string().uuid(), reason });
export const unlinkSchema = z.object({ placeholder_id: z.string().uuid(), reason });

/** The placeholder behind one story requirement, created if there is none. */
export async function expectRequirement(ctx: RequestContext, studyId: string, r: z.infer<typeof requirementSchema>): Promise<string> {
  const { data, error } = await ctx.db.rpc("story_expect", {
    p_study: studyId, p_step: r.step, p_artifact_num: r.artifact_num, p_country: r.study_country_id, p_site: r.study_site_id ?? null,
  });
  if (error) throw dbError(error);
  return data as string;
}

export async function linkRequirement(ctx: RequestContext, study: StudyRef, body: z.infer<typeof linkSchema>): Promise<string> {
  const placeholderId = await expectRequirement(ctx, study.id, body);
  // A new placeholder may already have been matched to this very document. Linking would then change nothing,
  // so the person's confirmation and reason are recorded explicitly instead of being lost.
  const { data: ph, error: phErr } = await ctx.db.from("placeholders").select("status, document_id").eq("id", placeholderId).maybeSingle();
  if (phErr) throw dbError(phErr);
  const unchanged = ph?.status === "fulfilled" && ph.document_id === body.document_id;
  const { error } = await ctx.db.rpc("link_placeholder", { p_placeholder: placeholderId, p_document: body.document_id, p_reason: body.reason });
  if (error) throw dbError(error);
  if (unchanged) {
    await writeAudit(ctx, {
      action: "placeholders.link_confirmed", studyId: study.study_id, documentId: body.document_id, field: `placeholders:${placeholderId}`,
      newValue: JSON.stringify({ status: "fulfilled", document_id: body.document_id }), reason: body.reason,
    });
  }
  return placeholderId;
}

export type StoryHistoryEntry = { at: string; who: string; what: "Expected" | "Linked" | "Unlinked" | "Changed"; document_id: string | null; reason: string | null };

/** The audit trail of the placeholders behind an event, newest first. Read as the user: no rows if they may not read the trail. */
export async function requirementHistory(ctx: RequestContext, studyId: string, placeholderIds: string[]): Promise<StoryHistoryEntry[]> {
  if (!placeholderIds.length) return [];
  const own = await ctx.db.from("placeholders").select("id").eq("study_id", studyId).in("id", placeholderIds);
  if (own.error) throw dbError(own.error);
  const ids = (own.data ?? []).map((p) => `placeholders:${p.id}`);
  if (!ids.length) return [];
  const { data, error } = await ctx.db.from("audit_trail").select("created_at, user_email, action, old_value, new_value, signature_reason")
    .in("field_changed", ids).order("created_at", { ascending: false }).limit(100);
  if (error) throw dbError(error);
  const parse = (v: string | null) => { try { return v ? JSON.parse(v) as Record<string, unknown> : {}; } catch { return {}; } };
  return (data ?? []).map((r) => {
    const before = parse(r.old_value), after = parse(r.new_value);
    const what: StoryHistoryEntry["what"] = r.action === "placeholders.insert" ? "Expected"
      : after.status === "fulfilled" ? "Linked" : after.status === "open" && before.status === "fulfilled" ? "Unlinked" : "Changed";
    return { at: r.created_at, who: r.user_email ?? "system", what,
      document_id: (what === "Unlinked" ? before.document_id : after.document_id) as string | null ?? null, reason: r.signature_reason ?? null };
  });
}

export async function unlinkRequirement(ctx: RequestContext, studyId: string, body: z.infer<typeof unlinkSchema>) {
  const { data, error } = await ctx.db.from("placeholders").select("id, status").eq("id", body.placeholder_id).eq("study_id", studyId).maybeSingle();
  if (error) throw dbError(error);
  if (!data || data.status !== "fulfilled") throw notFound();
  const res = await ctx.db.rpc("link_placeholder", { p_placeholder: body.placeholder_id, p_document: null, p_reason: body.reason });
  if (res.error) throw dbError(res.error);
}
