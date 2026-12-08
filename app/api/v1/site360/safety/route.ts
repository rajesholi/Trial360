import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { isoDate, reason, rowVersion } from "@/lib/api/db";
import { handle, invalidRequest, parseBody } from "@/lib/api/http";
import { site360DbError } from "@/lib/api/site360";
import { AE_OUTCOMES, AE_RELATEDNESS, AE_SEVERITIES, NOTIFY_METHODS, SAE_CATEGORIES } from "@/lib/site360/safety";

// Part 62c (D235 to D240): Site360 safety events. POST reports one; PATCH edits it, records that the sponsor was
// notified of an SAE, adds a follow-up, or closes / reopens / voids it. GET ?ae=<id> lists its follow-ups. The database
// functions check the site, study and role, stamp the person and server time and write the Site360 audit trail.
// The page reads ae_reports directly (select-only for users).

// A time the person enters (awareness, sponsor notified), sent with its offset by the browser.
const instant = z.string().datetime({ offset: true });

const fields = {
  study: z.string().uuid(),
  participant_id: z.string().uuid(),
  ae_number: z.string().trim().max(40).default(""),
  description: z.string().trim().min(3, "Describe the event (at least 3 characters)").max(4000),
  onset_date: isoDate.nullish(),
  severity: z.enum(AE_SEVERITIES),
  relatedness: z.enum(AE_RELATEDNESS),
  outcome: z.enum(AE_OUTCOMES).nullish(),
  is_serious: z.boolean().default(false),
  sae_category: z.enum(SAE_CATEGORIES).nullish(),
  awareness_at: instant.nullish(),
  narrative: z.string().trim().max(8000).default(""),
};
const createSchema = z.object(fields).strict();

const patchSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("edit"), id: z.string().uuid(), row_version: rowVersion, reason, ...fields }).strict(),
  z.object({ action: z.literal("notify"), id: z.string().uuid(), row_version: rowVersion, notified_at: instant,
    method: z.enum(NOTIFY_METHODS), reference: z.string().trim().max(200).default(""), reason: z.string().trim().max(2000).default("") }).strict(),
  z.object({ action: z.literal("followup"), id: z.string().uuid(), note: z.string().trim().min(3, "Add a note of at least 3 characters").max(4000) }).strict(),
  z.object({ action: z.literal("status"), id: z.string().uuid(), row_version: rowVersion, status: z.enum(["Open", "Closed", "Voided"]),
    note: z.string().trim().min(3, "Add a note of at least 3 characters").max(2000) }).strict(),
]);

type Fields = z.infer<typeof createSchema>;
const saveArgs = (id: string | null, b: Fields, version: number | null, why: string | null) => ({
  p_ae: id, p_study: b.study, p_participant: b.participant_id, p_ae_number: b.ae_number, p_description: b.description,
  p_onset: b.onset_date ?? null, p_severity: b.severity, p_relatedness: b.relatedness, p_outcome: b.outcome ?? null,
  p_is_serious: b.is_serious, p_sae_category: b.is_serious ? b.sae_category ?? null : null,
  p_awareness: b.is_serious ? b.awareness_at ?? null : null, p_narrative: b.narrative, p_row_version: version, p_reason: why,
});

export const GET = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const ae = z.string().uuid().safeParse(new URL(req.url).searchParams.get("ae"));
  if (!ae.success) throw invalidRequest("Choose an event");
  const { data, error } = await ctx.db.from("ae_followups").select("id, note, created_by_email, created_at").eq("ae_id", ae.data).order("created_at");
  if (error) throw site360DbError(error);
  return Response.json({ followups: data ?? [] });
});

export const POST = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const body = await parseBody(req, createSchema);
  const { data, error } = await ctx.db.rpc("site360_ae_save", saveArgs(null, body, null, null));
  if (error) throw site360DbError(error);
  return Response.json(data, { status: 201 });
});

export const PATCH = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const body = await parseBody(req, patchSchema);
  const res = body.action === "edit"
    ? await ctx.db.rpc("site360_ae_save", saveArgs(body.id, body, body.row_version, body.reason))
    : body.action === "notify"
      ? await ctx.db.rpc("site360_ae_sponsor_notified", { p_ae: body.id, p_notified_at: body.notified_at, p_method: body.method,
          p_reference: body.reference, p_reason: body.reason, p_row_version: body.row_version })
      : body.action === "followup"
        ? await ctx.db.rpc("site360_ae_add_followup", { p_ae: body.id, p_note: body.note })
        : await ctx.db.rpc("site360_ae_set_status", { p_ae: body.id, p_status: body.status, p_note: body.note, p_row_version: body.row_version });
  if (res.error) throw site360DbError(res.error);
  return Response.json(res.data);
});
