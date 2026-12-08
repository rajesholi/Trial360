import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { isoDate } from "@/lib/api/db";
import { handle, invalidRequest, parseBody } from "@/lib/api/http";
import { site360DbError } from "@/lib/api/site360";
import { loadStudySchedule, pickToday } from "@/lib/api/visits";
import { isOpenDeviation } from "@/lib/site360/deviations";
import { saeClock } from "@/lib/site360/safety";
import { addDays, mondayOf } from "@/lib/site360/visitSchedule";

// Part 69e (D228, D229): the CRC's week at a glance for one study at the caller's site. Visits come from the same
// schedule engine as the participant list and Visits & follow-ups, so every page agrees. Participant codes only, no
// names (S-06). The week runs Monday to Sunday by the browser's date (sites have no time-zone setting yet).
// POST changes the caller's own pop-up setting, or asks once per day whether to show the pop-up.

const SHOWN = new Set(["upcoming", "overdue", "done", "missed", "not_done"]);

export const GET = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const q = new URL(req.url).searchParams;
  const study = z.string().uuid().safeParse(q.get("study"));
  if (!study.success) throw invalidRequest("Choose a study");
  const week = q.get("week") === "next" ? "next" : "this";
  const today = pickToday(q.get("today"));
  const start = addDays(mondayOf(today), week === "next" ? 7 : 0);
  const end = addDays(start, 6);

  const s = await loadStudySchedule(ctx, study.data, today);
  const [tasksR, devR, aeR, monR, prefR, meR] = await Promise.all([
    ctx.db.from("site_tasks").select("id, title, due_date, priority, status, assigned_to, assigned_to_name").eq("study_id", study.data).eq("site_id", s.site.id).eq("status", "Open").order("due_date", { ascending: true, nullsFirst: false }),
    ctx.db.from("protocol_deviations").select("id, status").eq("study_id", study.data).eq("site_id", s.site.id).is("voided_at", null),
    ctx.db.from("ae_reports").select("id, status, is_serious, ae_number, participant_id, sponsor_due_at, sponsor_notified_at").eq("study_id", study.data).eq("site_id", s.site.id),
    // Part 62b: open monitoring action items past their due date.
    ctx.db.from("monitoring_action_items").select("id, description, due_date, priority, assigned_to_name").eq("study_id", study.data).eq("site_id", s.site.id)
      .eq("status", "Open").lt("due_date", today).order("due_date"),
    ctx.db.from("site360_user_prefs").select("summary_on_login").eq("user_id", ctx.user.id).maybeSingle(),
    ctx.db.from("user_roles").select("full_name").eq("user_id", ctx.user.id).eq("is_active", true).limit(1).maybeSingle(),
  ]);
  for (const r of [tasksR, devR, aeR, monR, prefR]) if (r.error) throw site360DbError(r.error);

  type Item = { participant_id: string; participant_code: string | null; key: string; label: string; kind: string; date: string; basis: string | null;
    state: string; window_start: string | null; window_end: string | null; prep_note: string | null };
  const visits: Item[] = [];
  const overdue: Item[] = [];
  const closing: Item[] = [];
  let waiting = 0;
  for (const p of s.participants) {
    const sch = p.schedule;
    if (!sch) continue;
    if (!sch.ended && !sch.next && sch.waiting) waiting++;
    for (const o of sch.occurrences) {
      if (!o.date) continue;
      const item: Item = { participant_id: p.id, participant_code: p.participant_code, key: o.key, label: o.label, kind: o.kind, date: o.date, basis: o.basis,
        state: o.state, window_start: o.window_start, window_end: o.window_end, prep_note: o.record?.prep_note ?? null };
      if (o.state === "overdue") overdue.push(item);
      else if (o.state === "upcoming" && o.window_end && o.window_start && o.window_start <= today && o.window_end >= today && o.window_end <= addDays(today, 3)) closing.push(item);
      if (SHOWN.has(o.state) && o.date >= start && o.date <= end) visits.push(item);
    }
  }
  const byDate = (a: Item, b: Item) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.participant_code ?? "").localeCompare(b.participant_code ?? ""));
  visits.sort(byDate); overdue.sort(byDate); closing.sort(byDate);

  const tasks = (tasksR.data ?? []).filter((t) => !t.due_date || t.due_date <= end);
  const mine = tasks.filter((t) => t.assigned_to === ctx.user.id);
  const fullName = (meR.data?.full_name as string | null) ?? "";
  // Part 62c: SAEs not yet reported to the sponsor (due within 24 h of awareness, or late).
  const codeOf = new Map(s.participants.map((p) => [p.id, p.participant_code]));
  const nowMs = Date.now();
  const saes = (aeR.data ?? []).flatMap((a) => {
    const c = saeClock(a, nowMs);
    return c.state === "due" || c.state === "late" ? [{ id: a.id, ae_number: a.ae_number as string | null, participant_id: a.participant_id as string | null,
      participant_code: a.participant_id ? codeOf.get(a.participant_id) ?? null : null, due: c.due, late: c.state === "late" }] : [];
  }).sort((a, b) => (a.due < b.due ? -1 : 1));
  return Response.json({
    today, week, start, end,
    first_name: fullName.trim().split(/\s+/)[0] || null,
    generated_at: new Date().toISOString(),
    plan: s.plan ? { ready: s.plan.ready } : null,
    counts: {
      visits: visits.filter((v) => v.kind !== "follow_up" && v.state !== "done").length,
      booked: visits.filter((v) => v.kind !== "follow_up" && v.basis === "booked" && v.state !== "done").length,
      estimated: visits.filter((v) => v.kind !== "follow_up" && (v.basis === "estimated" || v.basis === "projected") && v.state !== "done").length,
      follow_ups: visits.filter((v) => v.kind === "follow_up" && v.state !== "done").length,
      done: visits.filter((v) => v.state === "done").length,
      overdue: overdue.length, waiting,
      tasks: tasks.length, my_tasks: mine.length,
      tasks_overdue: tasks.filter((t) => t.due_date && t.due_date < today).length,
      open_deviations: (devR.data ?? []).filter((d) => isOpenDeviation(d.status)).length,
      open_aes: (aeR.data ?? []).filter((a) => a.status === "Open").length,
      open_saes: (aeR.data ?? []).filter((a) => a.status === "Open" && a.is_serious).length,
    },
    attention: { overdue, closing, tasks_overdue: tasks.filter((t) => t.due_date && t.due_date < today), saes, monitoring_overdue: monR.data ?? [] },
    visits,
    my_tasks: mine,
    tasks,
    pref: { summary_on_login: prefR.data?.summary_on_login ?? false },
  });
});

const prefSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("pref"), summary_on_login: z.boolean() }).strict(),
  z.object({ action: z.literal("check"), today: isoDate }).strict(),
]);

export const POST = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const body = await parseBody(req, prefSchema);
  if (body.action === "pref") {
    const { data, error } = await ctx.db.rpc("site360_set_summary_pref", { p_on: body.summary_on_login });
    if (error) throw site360DbError(error);
    return Response.json({ summary_on_login: (data as { summary_on_login: boolean }).summary_on_login });
  }
  const { data, error } = await ctx.db.rpc("site360_summary_check", { p_today: pickToday(body.today) });
  if (error) throw site360DbError(error);
  return Response.json({ show: data === true });
});
