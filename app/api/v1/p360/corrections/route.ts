import { z } from "zod";
import { requireAccount, requireUser } from "@/lib/api/auth";
import { handle, invalidRequest, parseBody } from "@/lib/api/http";
import { p360DbError } from "@/lib/api/p360";
import { sendPendingAlertEmails } from "@/lib/p360/alertMail";

const uuid = z.string().uuid();
const answer = z.union([z.number(), z.boolean(), z.string().max(4000), z.null()]);

// Part 51: corrections as data change requests. GET ?study=<uuid> (staff): the study's requests, pending first, and
// the time limit. GET with no study (participant): their recent entries with the answers in force and requests.
export const GET = handle(async (req: Request) => {
  const study = new URL(req.url).searchParams.get("study");
  if (!study) {
    const ctx = await requireAccount(req);
    const { data, error } = await ctx.db.rpc("p360_my_entries");
    if (error) throw p360DbError(error);
    return Response.json({ entries: data ?? [] });
  }
  const ctx = await requireUser(req);
  if (!uuid.safeParse(study).success) throw invalidRequest("Invalid study.");
  const [list, days, canDecide] = await Promise.all([
    ctx.db.rpc("p360_correction_list", { p_study: study }),
    ctx.db.rpc("p360_correction_days", { p_study: study }),
    ctx.db.rpc("p360_library_can_publish", { p_org: ctx.orgId }),
  ]);
  if (list.error) throw p360DbError(list.error);
  return Response.json({ corrections: list.data ?? [], correction_days: days.data ?? 7, can_decide: !!canDecide.data });
});

const raise = z.object({
  response_id: uuid,
  changes: z.record(z.string().min(1).max(200), answer),
  reason: z.string().trim().min(3, "Say what was wrong (at least 3 characters).").max(2000),
  noticed_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter the date as YYYY-MM-DD."),
  source_note: z.string().trim().max(2000).optional(),
  late_reason: z.string().trim().max(2000).optional(),
});

// Participant or site staff: raise a correction. The database decides who the caller is and applies the rules.
export const POST = handle(async (req: Request) => {
  const ctx = await requireAccount(req);
  const b = await parseBody(req, raise);
  const { data, error } = await ctx.db.rpc("p360_request_correction", {
    p_response: b.response_id, p_changes: b.changes, p_reason: b.reason, p_noticed_on: b.noticed_on,
    p_source_note: b.source_note ?? null, p_late_reason: b.late_reason ?? null,
  });
  if (error) throw p360DbError(error);
  return Response.json({ ok: true, id: data }, { status: 201 });
});

const decide = z.object({
  correction_id: uuid,
  decision: z.enum(["approve", "reject"]),
  reason: z.string().trim().max(2000).optional(),
});

// Investigator (not the requester): approve or reject. An approved correction is checked against the safety rules.
export const PUT = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const b = await parseBody(req, decide);
  const { data, error } = await ctx.db.rpc("p360_decide_correction", { p_correction: b.correction_id, p_decision: b.decision, p_reason: b.reason ?? null });
  if (error) throw p360DbError(error);
  if (data === "approved") await sendPendingAlertEmails(20);
  return Response.json({ ok: true, state: data });
});

const days = z.object({ study_id: uuid, days: z.number().int().min(1).max(60) });

// Investigator: how many days participants have to report a mistake.
export const PATCH = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const b = await parseBody(req, days);
  const { error } = await ctx.db.rpc("p360_save_correction_days", { p_study: b.study_id, p_days: b.days });
  if (error) throw p360DbError(error);
  return Response.json({ ok: true });
});
