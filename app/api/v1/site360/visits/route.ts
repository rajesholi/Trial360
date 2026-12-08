import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { isoDate } from "@/lib/api/db";
import { forbidden, handle, invalidRequest, notFound, parseBody } from "@/lib/api/http";
import { serviceClient } from "@/lib/api/service";
import { site360DbError } from "@/lib/api/site360";
import { VISIT_WRITE_ROLES, loadStudySchedule, pickToday } from "@/lib/api/visits";
import { insideWindow, type Occurrence } from "@/lib/site360/visitSchedule";

// Part 69b/69c (D224 to D227): participants' visit dates. GET works them out from the study's approved visit plan and
// what staff recorded; ?participant=<id> adds that participant's full schedule. POST records one visit occurrence
// (book, done, missed, not done, prep note, void). The server works out the occurrence's target and window itself
// (never from the browser) and the database function checks the site, role and reasons and writes the audit trail.
// Fix 29 (D233): the target and window reach the database only as a single-use proof the server writes with the
// service role (site360_visit_windows); the function reads them from there, so a direct call can't send its own.

const lean = (o: Occurrence | null) => o && {
  key: o.key, label: o.label, code: o.code, kind: o.kind, date: o.date, basis: o.basis, state: o.state, target: o.target,
  window_start: o.window_start, window_end: o.window_end, appointment: o.appointment, done_on: o.done_on,
  appointment_outside_window: o.appointment_outside_window, prep_note: o.record?.prep_note ?? null,
};

export const GET = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const q = new URL(req.url).searchParams;
  const study = z.string().uuid().safeParse(q.get("study"));
  if (!study.success) throw invalidRequest("Choose a study");
  const participant = q.get("participant");
  if (participant && !z.string().uuid().safeParse(participant).success) throw invalidRequest("Unknown participant");
  const s = await loadStudySchedule(ctx, study.data, pickToday(q.get("today")), participant);
  return Response.json({
    today: s.today,
    plan: s.plan && { version_id: s.plan.version_id, version_no: s.plan.version_no, approved_at: s.plan.approved_at, schedule_only: s.plan.schedule_only, ready: s.plan.ready },
    can: { write: VISIT_WRITE_ROLES.includes(ctx.role) },
    participants: s.participants.map((p) => ({
      id: p.id, participant_code: p.participant_code, status: p.status,
      next: lean(p.schedule?.next ?? null), then: lean(p.schedule?.then ?? null),
      overdue: (p.schedule?.overdue ?? []).map(lean), waiting: p.schedule?.waiting ?? null, ended: p.schedule?.ended ?? false,
      ...(participant ? { occurrences: (p.schedule?.occurrences ?? []).map((o) => ({ ...lean(o), row_version: o.record?.row_version ?? null, reason: o.record?.reason ?? null, cycle: o.cycle })) } : {}),
    })),
  });
});

const schema = z.object({
  participant: z.string().uuid(),
  occurrence: z.string().regex(/^[A-Za-z0-9._-]{1,100}$/),
  action: z.enum(["book", "done", "missed", "not_done", "note", "void"]),
  date: isoDate.nullish(),
  reason: z.string().trim().max(1000).default(""),
  note: z.string().trim().max(1000).default(""),
  row_version: z.number().int().min(1).nullish(),
  today: isoDate.nullish(),
}).strict();

export const POST = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const body = await parseBody(req, schema);
  if ((body.action === "book" || body.action === "done") && !body.date) throw invalidRequest("Enter the date");
  const { data: p, error } = await ctx.db.from("participants").select("id, study_id").eq("id", body.participant).maybeSingle();
  if (error) throw site360DbError(error);
  if (!p) throw notFound("Participant not found");
  const s = await loadStudySchedule(ctx, p.study_id, pickToday(body.today ?? null), p.id);
  if (!s.plan) throw invalidRequest("This study has no approved visit schedule yet. Set it up in Source documents and ask the PI to approve it");
  const occ = s.participants[0]?.schedule?.occurrences.find((o) => o.key === body.occurrence);
  if (!occ) throw notFound("That visit is not in this participant's schedule. Refresh the page");
  if (!VISIT_WRITE_ROLES.includes(ctx.role) || !ctx.orgId) throw forbidden("Your role can view this but not record changes");
  // Written only after the user, their role and the participant are checked; the function still checks them again.
  const { data: proof, error: pErr } = await serviceClient().from("site360_visit_windows").insert([{
    org_id: ctx.orgId, user_id: ctx.user.id, participant_id: p.id, plan_version_id: s.plan.version_id, occurrence_key: occ.key,
    visit_key: occ.visit_key, label: occ.label, target_date: occ.target, window_start: occ.window_start, window_end: occ.window_end,
  }]).select("id").single();
  if (pErr || !proof) throw site360DbError(pErr);
  const { data, error: rErr } = await ctx.db.rpc("site360_visit_record", {
    p_proof: proof.id, p_participant: p.id, p_occurrence: occ.key, p_action: body.action,
    p_date: body.date ?? null, p_reason: body.reason, p_note: body.note, p_row_version: body.row_version ?? null,
  });
  if (rErr) throw site360DbError(rErr);
  const outside = (body.action === "book" || body.action === "done") && !!body.date && !insideWindow(occ, body.date);
  return Response.json({
    record: data, label: occ.label, out_of_window: outside,
    // A person decides; the page only offers to start a deviation for a missed or out-of-window visit.
    offer_deviation: body.action === "missed" || (body.action === "done" && outside),
  }, { status: 200 });
});
