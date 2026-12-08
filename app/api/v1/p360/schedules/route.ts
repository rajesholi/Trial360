import { requireUser } from "@/lib/api/auth";
import { handle, parseBody } from "@/lib/api/http";
import { p360DbError } from "@/lib/api/p360";
import { checkSchedule, scheduleArgs, scheduleSchema } from "@/lib/api/p360-schedules";

// Site staff: study schedules (Part 47). Lists the organisation's studies, their schedule entries, the published
// questionnaire versions that can be scheduled, and how many participants are enrolled per study.
export const GET = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const [{ data: canEdit }, { data: canPublish }] = await Promise.all([
    ctx.db.rpc("p360_library_can_edit", { p_org: ctx.orgId }),
    ctx.db.rpc("p360_library_can_publish", { p_org: ctx.orgId }),
  ]);
  const [studies, schedules, versions, participants] = await Promise.all([
    ctx.db.from("studies").select("id, study_id, protocol").eq("org_id", ctx.orgId).order("study_id"),
    ctx.db.from("study_instrument_config")
      .select("id, study_id, instrument_version_id, label, frequency, repeat_every_days, occurrences, start_day, open_time, window_hours, default_timezone, missed_is_deviation, status, created_at, updated_at, activated_at, activate_reason, ended_at, end_reason")
      .eq("org_id", ctx.orgId).neq("status", "discarded").order("created_at", { ascending: false }),
    ctx.db.from("instrument_versions")
      .select("id, version_label, status, instruments!inner(id, name, org_id, estimated_minutes, deleted_at)")
      .in("status", ["published", "retired"]).eq("instruments.org_id", ctx.orgId),
    ctx.db.from("participants").select("study_id, status").eq("org_id", ctx.orgId),
  ]);
  for (const r of [studies, schedules, versions, participants]) if (r.error) throw p360DbError(r.error);
  const enrolled: Record<string, number> = {};
  for (const p of participants.data ?? []) {
    if (["enrolled", "active", "randomized"].includes(String(p.status ?? "").toLowerCase())) enrolled[p.study_id] = (enrolled[p.study_id] ?? 0) + 1;
  }
  return Response.json({
    can_edit: !!canEdit, can_publish: !!canPublish, studies: studies.data ?? [], schedules: schedules.data ?? [],
    versions: (versions.data ?? []).map((v) => {
      const i = v.instruments as unknown as { id: string; name: string; estimated_minutes: number | null; deleted_at: string | null };
      return { id: v.id, version_label: v.version_label, status: v.status, instrument_id: i.id, name: i.name, estimated_minutes: i.estimated_minutes };
    }),
    enrolled,
  });
});

// Draft a schedule entry (Coordinator, Investigator, PI). Nothing reaches participants until it is activated.
export const POST = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const body = await parseBody(req, scheduleSchema);
  checkSchedule(body);
  const { data, error } = await ctx.db.rpc("p360_save_schedule", scheduleArgs(null, body));
  if (error) throw p360DbError(error);
  return Response.json({ id: data }, { status: 201 });
});
