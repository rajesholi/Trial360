import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { handle, parseBody } from "@/lib/api/http";
import { p360DbError } from "@/lib/api/p360";

const uuid = z.string().uuid();
const reason = z.string().trim().min(3, "Give a reason (at least 3 characters).").max(1000);

const addSchema = z.object({
  study_id: uuid,
  instrument_version_id: uuid,
  link_id: z.string().min(1).max(200),
  operator: z.enum([">=", "<=", "="]),
  value: z.union([z.number(), z.boolean(), z.string().max(200)]),
  level: z.enum(["urgent", "review"]),
  label: z.string().trim().min(3, "Give the rule a short name (at least 3 characters).").max(200),
  reason,
});

// Investigator or PI: add a safety alert rule for a study (Part 50). The database checks the rule suits the question.
export const POST = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const b = await parseBody(req, addSchema);
  const { data, error } = await ctx.db.rpc("p360_add_alert_rule", {
    p_study: b.study_id, p_version: b.instrument_version_id, p_link_id: b.link_id, p_operator: b.operator, p_value: b.value,
    p_level: b.level, p_label: b.label, p_reason: b.reason,
  });
  if (error) throw p360DbError(error);
  return Response.json({ ok: true, id: data }, { status: 201 });
});

const retireSchema = z.object({ rule_id: uuid, reason });

// Investigator or PI: retire a rule (kept for the audit trail; it stops raising new alerts).
export const DELETE = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const b = await parseBody(req, retireSchema);
  const { error } = await ctx.db.rpc("p360_retire_alert_rule", { p_rule: b.rule_id, p_reason: b.reason });
  if (error) throw p360DbError(error);
  return Response.json({ ok: true });
});
