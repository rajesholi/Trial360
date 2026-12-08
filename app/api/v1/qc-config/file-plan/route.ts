import { z } from "zod";
import { requirePermission, requireUser } from "@/lib/api/auth";
import { dbError, reason } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";
import { PERMISSIONS } from "@/lib/permissions";

// Collaboration steps (Part 26, WFL-02) go to a contributing role; QC steps to an approving role (checked again in the database).
const step = z.object({
  step_type: z.enum(["collaboration", "inbound_qc", "post_approval_qc"]),
  assignee_role: z.enum(PERMISSIONS.upload_document).or(z.enum(PERMISSIONS.approve_document)).nullable().default(null),
  duration_days: z.number().int().min(1).max(365),
}).strict();
const schema = z.object({
  artifact_num: z.string().trim().regex(/^\d{2}\.\d{2}\.\d{2}$/, "Use an artifact number like 01.01.01").nullable(),
  steps: z.array(step).min(1, "A File Plan needs at least one QC step").max(10),
  reason,
}).strict()
  .refine((b) => b.steps.find((s) => s.step_type !== "collaboration")?.step_type === "inbound_qc", { message: "The first QC step must be Inbound QC", path: ["steps"] })
  .refine((b) => b.steps.findIndex((s) => s.step_type === "collaboration") <= 0 || b.steps.every((s, i) => s.step_type !== "collaboration" || b.steps.slice(0, i).every((x) => x.step_type === "collaboration")),
    { message: "Collaboration steps come before the QC steps", path: ["steps"] });

// Replaces the File Plan for one artifact, or the organisation default (artifact_num null).
// Applies to documents submitted from now on; tasks already open keep their assignee.
export const PUT = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "run_quality_checks");
  const body = await parseBody(req, schema);
  const { error } = await ctx.db.rpc("set_file_plan", { p_artifact: body.artifact_num, p_steps: body.steps, p_reason: body.reason });
  if (error) throw dbError(error);
  return Response.json({ artifact_num: body.artifact_num, steps: body.steps });
});
