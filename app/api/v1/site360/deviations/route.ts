import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { isoDate, reason, rowVersion } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";
import { site360DbError } from "@/lib/api/site360";
import { DEVIATION_CATEGORIES, DEVIATION_SEVERITIES } from "@/lib/site360/deviations";

// Part 69a (D220 to D223): Site360 protocol deviations. POST logs one; PATCH edits, changes the status or voids one.
// The database functions check the site, study and role, number the deviation, stamp the person and server time
// and write the Site360 audit trail. The page reads the table directly (select-only for users).

const fields = {
  study: z.string().uuid(),
  participant_id: z.string().uuid().nullish(),
  deviation_date: isoDate,
  category: z.enum(DEVIATION_CATEGORIES),
  severity: z.enum(DEVIATION_SEVERITIES),
  description: z.string().trim().min(5, "Describe the deviation (at least 5 characters)").max(4000),
  root_cause: z.string().trim().max(4000).default(""),
  capa_required: z.boolean().default(false),
  capa_description: z.string().trim().max(4000).default(""),
  ae_report_id: z.string().uuid().nullish(),
};

const createSchema = z.object(fields).strict();

const patchSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("edit"), id: z.string().uuid(), row_version: rowVersion, reason, ...fields }).strict(),
  z.object({ action: z.literal("status"), id: z.string().uuid(), row_version: rowVersion,
    status: z.enum(["Open", "Under review", "Closed"]), note: z.string().trim().max(2000).default("") }).strict(),
  z.object({ action: z.literal("void"), id: z.string().uuid(), row_version: rowVersion, reason }).strict(),
]);

type Fields = z.infer<typeof createSchema>;
const saveArgs = (id: string | null, b: Fields, version: number | null, why: string | null) => ({
  p_deviation: id, p_study: b.study, p_participant: b.participant_id ?? null, p_date: b.deviation_date,
  p_category: b.category, p_description: b.description, p_severity: b.severity, p_root_cause: b.root_cause,
  p_capa_required: b.capa_required, p_capa: b.capa_description, p_ae: b.ae_report_id ?? null,
  p_row_version: version, p_reason: why,
});

export const POST = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const body = await parseBody(req, createSchema);
  const { data, error } = await ctx.db.rpc("site360_deviation_save", saveArgs(null, body, null, null));
  if (error) throw site360DbError(error);
  return Response.json(data, { status: 201 });
});

export const PATCH = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const body = await parseBody(req, patchSchema);
  const res = body.action === "edit"
    ? await ctx.db.rpc("site360_deviation_save", saveArgs(body.id, body, body.row_version, body.reason))
    : body.action === "status"
      ? await ctx.db.rpc("site360_deviation_set_status", { p_deviation: body.id, p_status: body.status, p_note: body.note, p_row_version: body.row_version })
      : await ctx.db.rpc("site360_deviation_void", { p_deviation: body.id, p_reason: body.reason, p_row_version: body.row_version });
  if (res.error) throw site360DbError(res.error);
  return Response.json(res.data);
});
