// Readiness checklists per inspection type (HLT-07, Part 39). Templates belong to the organisation; a check copies a
// template's items into a study and is answered there. The database guards and audits every change.
import { z } from "zod";
import type { RequestContext } from "./auth";
import { dbError, idParam } from "./db";
import { notFound } from "./http";

export const INSPECTION_TYPES = ["sponsor_audit", "regulatory_inspection", "site_inspection", "internal_audit", "other"] as const;

export const itemSchema = z.object({
  id: z.string().uuid().optional(),
  text: z.string().trim().min(1).max(500),
  guidance: z.string().trim().max(2000).nullable().optional(),
  zone: z.string().regex(/^(0[1-9]|1[01])$/, "Zone is 01 to 11").nullable().optional(),
}).strict();

const CHECKLIST_COLUMNS = "id, name, inspection_type, description, active, row_version, updated_at, created_at";
const ITEM_COLUMNS = "id, checklist_id, position, text, guidance, zone";

/** The organisation's checklists with their current items, in order. */
export async function listChecklists(ctx: RequestContext) {
  const { data: lists, error } = await ctx.db.from("readiness_checklists").select(CHECKLIST_COLUMNS).order("name");
  if (error) throw dbError(error);
  const ids = (lists ?? []).map((l) => l.id);
  const { data: items, error: itemErr } = ids.length
    ? await ctx.db.from("readiness_checklist_items").select(ITEM_COLUMNS).in("checklist_id", ids).is("removed_at", null).order("position")
    : { data: [], error: null };
  if (itemErr) throw dbError(itemErr);
  return (lists ?? []).map((l) => ({ ...l, items: (items ?? []).filter((i) => i.checklist_id === l.id) }));
}

export async function loadChecklist(ctx: RequestContext, checklistId: string) {
  const id = idParam(checklistId);
  const lists = await listChecklists(ctx);
  const list = lists.find((l) => l.id === id);
  if (!list) throw notFound();
  return list;
}

/**
 * Brings a checklist's items in line with the list given: items not listed are removed (softly), listed items with an
 * id are updated where they changed, new ones are added; positions follow the list order.
 */
export async function replaceItems(ctx: RequestContext, checklist: { id: string; items: { id: string; position: number; text: string; guidance: string | null; zone: string | null }[] },
  items: z.infer<typeof itemSchema>[], changeReason: string) {
  const current = new Map(checklist.items.map((i) => [i.id, i]));
  const keep = new Set(items.filter((i) => i.id).map((i) => i.id!));
  for (const id of keep) if (!current.has(id)) throw notFound("Item not found");

  for (const old of checklist.items) {
    if (keep.has(old.id)) continue;
    const { error } = await ctx.db.from("readiness_checklist_items").update({ removed_at: new Date(0).toISOString(), change_reason: changeReason })
      .eq("id", old.id);
    if (error) throw dbError(error);
  }
  for (const [n, item] of items.entries()) {
    const fields = { position: n + 1, text: item.text, guidance: item.guidance ?? null, zone: item.zone ?? null };
    if (item.id) {
      const old = current.get(item.id)!;
      if (old.position === fields.position && old.text === fields.text && old.guidance === fields.guidance && old.zone === fields.zone) continue;
      const { error } = await ctx.db.from("readiness_checklist_items").update({ ...fields, change_reason: changeReason }).eq("id", item.id);
      if (error) throw dbError(error);
    } else {
      const { error } = await ctx.db.from("readiness_checklist_items").insert([{ checklist_id: checklist.id, ...fields, change_reason: changeReason }]);
      if (error) throw dbError(error);
    }
  }
}

const CHECK_COLUMNS = "id, study_id, checklist_id, title, inspection_type, status, completed_at, completed_by, result, created_at, created_by";

/** A check the user can see, with its answers in order. */
export async function loadCheck(ctx: RequestContext, checkId: string) {
  const id = idParam(checkId);
  const { data: check, error } = await ctx.db.from("readiness_checks").select(CHECK_COLUMNS).eq("id", id).maybeSingle();
  if (error) throw dbError(error);
  if (!check) throw notFound();
  const { data: answers, error: ansErr } = await ctx.db.from("readiness_check_answers")
    .select("id, position, text, guidance, zone, answer, note, answered_by, answered_at, row_version").eq("check_id", id).order("position");
  if (ansErr) throw dbError(ansErr);
  return { ...check, answers: answers ?? [] };
}

export async function listChecks(ctx: RequestContext, studyId: string) {
  const { data, error } = await ctx.db.from("readiness_checks").select(CHECK_COLUMNS).eq("study_id", studyId).order("created_at", { ascending: false });
  if (error) throw dbError(error);
  const ids = (data ?? []).map((c) => c.id);
  const { data: answers, error: ansErr } = ids.length
    ? await ctx.db.from("readiness_check_answers").select("check_id, answer").in("check_id", ids)
    : { data: [], error: null };
  if (ansErr) throw dbError(ansErr);
  return (data ?? []).map((c) => {
    const mine = (answers ?? []).filter((a) => a.check_id === c.id);
    return { ...c, total: mine.length, answered: mine.filter((a) => a.answer).length };
  });
}
