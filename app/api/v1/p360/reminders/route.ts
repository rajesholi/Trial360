import { z } from "zod";
import { requireAccount, requireUser } from "@/lib/api/auth";
import { handle, invalidRequest, parseBody } from "@/lib/api/http";
import { p360DbError } from "@/lib/api/p360";

const uuid = z.string().uuid();
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Enter the time as HH:MM.");

// Part 52: reminders. GET ?study=<uuid> (staff): the study's settings, per-participant status. GET with no study
// (participant): their reminder messages and whether reminders are on.
export const GET = handle(async (req: Request) => {
  const params = new URL(req.url).searchParams;
  const study = params.get("study");
  const participant = params.get("participant");
  // Staff: every reminder for one participant, per window (timeline).
  if (participant) {
    const ctx = await requireUser(req);
    if (!uuid.safeParse(participant).success) throw invalidRequest("Invalid participant.");
    const { data, error } = await ctx.db.rpc("p360_window_reminders", { p_participant: participant });
    if (error) throw p360DbError(error);
    return Response.json({ reminders: data ?? [] });
  }
  if (!study) {
    const ctx = await requireAccount(req);
    const { data, error } = await ctx.db.rpc("p360_my_reminders");
    if (error) throw p360DbError(error);
    return Response.json(data);
  }
  const ctx = await requireUser(req);
  if (!uuid.safeParse(study).success) throw invalidRequest("Invalid study.");
  const [settings, status] = await Promise.all([
    ctx.db.rpc("p360_reminder_settings", { p_study: study }),
    ctx.db.rpc("p360_reminder_status", { p_study: study }),
  ]);
  if (settings.error) throw p360DbError(settings.error);
  if (status.error) throw p360DbError(status.error);
  return Response.json({ settings: settings.data, status: status.data ?? [] });
});

const settings = z.object({
  study_id: uuid,
  on: z.boolean(),
  before_close_hours: z.number().int().min(0).max(24),
  quiet_start: hhmm,
  quiet_end: hhmm,
  daily_limit: z.number().int().min(1).max(10),
  approval_ref: z.string().trim().max(200).optional(),
  approval_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter the date as YYYY-MM-DD.").optional(),
});

// Investigator or PI: reminder settings for a study. Switching on needs the ethics/IRB approval reference and date.
export const PUT = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const b = await parseBody(req, settings);
  const { error } = await ctx.db.rpc("p360_save_reminder_settings", {
    p_study: b.study_id, p_on: b.on, p_before_hours: b.before_close_hours, p_quiet_start: b.quiet_start, p_quiet_end: b.quiet_end,
    p_daily_limit: b.daily_limit, p_approval_ref: b.approval_ref ?? null, p_approval_date: b.approval_date ?? null,
  });
  if (error) throw p360DbError(error);
  return Response.json({ ok: true });
});

const choice = z.object({ off: z.boolean() });

// Participant: switch their own email reminders off or on.
export const PATCH = handle(async (req: Request) => {
  const ctx = await requireAccount(req);
  const b = await parseBody(req, choice);
  const { error } = await ctx.db.rpc("p360_set_my_reminders", { p_off: b.off });
  if (error) throw p360DbError(error);
  return Response.json({ ok: true });
});
