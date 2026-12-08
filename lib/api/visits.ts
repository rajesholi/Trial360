// Part 69b: load a study's visit schedule for the caller's site and work out every participant's visits. Used by the
// visits API (participant list, participant page, Visits & follow-ups) and the Summary API (69e), so they agree.
import type { RequestContext } from "@/lib/api/auth";
import { notFound } from "@/lib/api/http";
import { site360DbError } from "@/lib/api/site360";
import { siteForStudy } from "@/lib/api/sourceDocs";
import { ContentSchema, isScheduleOnly, type Content } from "@/lib/site360/sourceDocs";
import { addDays, expandSchedule, scheduleReady, type ParticipantSchedule, type VisitRecord } from "@/lib/site360/visitSchedule";

/** Roles that may record visits (same as the database's site360_staff_site write check). */
export const VISIT_WRITE_ROLES = ["Site Coordinator", "Investigator", "Regulatory", "System Administrator"];

export type PlanInfo = { version_id: string; version_no: number; approved_at: string | null; schedule_only: boolean; ready: boolean; content: Content };
export type ParticipantRow = { id: string; participant_code: string | null; full_name: string | null; status: string | null };
export type StudySchedule = {
  site: { id: string; name: string };
  plan: PlanInfo | null;
  participants: (ParticipantRow & { schedule: ParticipantSchedule | null })[];
  today: string;
};

/** The day to classify dates by: the browser's local date when it is within a day of the server's (UTC) date,
 *  otherwise the server's. Only used to decide "overdue" and "upcoming" on screen; nothing is stored from it. */
export function pickToday(clientToday: string | null): string {
  const server = new Date().toISOString().slice(0, 10);
  if (clientToday && /^\d{4}-\d{2}-\d{2}$/.test(clientToday) && clientToday >= addDays(server, -1) && clientToday <= addDays(server, 1)) return clientToday;
  return server;
}

export async function loadStudySchedule(ctx: RequestContext, studyId: string, today: string, participantId?: string | null): Promise<StudySchedule> {
  const site = await siteForStudy(ctx, studyId);
  if (!site) throw notFound("That study is not one of this site's studies");
  const { data: ver, error: vErr } = await ctx.db.from("visit_plan_versions").select("id, version_no, approved_at, content")
    .eq("study_id", studyId).eq("site_id", site.id).eq("status", "approved").maybeSingle();
  if (vErr) throw site360DbError(vErr);
  let plan: PlanInfo | null = null;
  if (ver) {
    const parsed = ContentSchema.safeParse(ver.content);
    if (parsed.success) plan = { version_id: ver.id, version_no: ver.version_no, approved_at: ver.approved_at, schedule_only: isScheduleOnly(parsed.data), ready: scheduleReady(parsed.data), content: parsed.data };
  }
  let pq = ctx.db.from("participants").select("id, participant_code, full_name, status").eq("study_id", studyId).eq("site_id", site.id);
  if (participantId) pq = pq.eq("id", participantId);
  const { data: people, error: pErr } = await pq.order("participant_code");
  if (pErr) throw site360DbError(pErr);
  if (participantId && !people?.length) throw notFound("Participant not found");
  let rq = ctx.db.from("participant_visits").select("id, participant_id, occurrence_key, visit_key, status, appointment_date, done_on, prep_note, reason, row_version")
    .eq("study_id", studyId).eq("site_id", site.id).is("voided_at", null);
  if (participantId) rq = rq.eq("participant_id", participantId);
  const { data: recs, error: rErr } = await rq;
  if (rErr) throw site360DbError(rErr);
  const byP = new Map<string, VisitRecord[]>();
  for (const r of recs ?? []) {
    const list = byP.get(r.participant_id) ?? [];
    list.push(r as VisitRecord);
    byP.set(r.participant_id, list);
  }
  return {
    site: { id: site.id, name: site.name },
    plan,
    today,
    participants: (people ?? []).map((p) => ({
      ...(p as ParticipantRow),
      schedule: plan && plan.ready ? expandSchedule({ content: plan.content, participantStatus: p.status, records: byP.get(p.id) ?? [], today }) : null,
    })),
  };
}
