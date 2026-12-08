// Part 69b (docs/part69-plan.md, "Scheduling rules"): each participant's visit dates, worked out from the study's
// approved visit plan (lib/site360/sourceDocs.ts) and what staff recorded (participant_visits). Pure and
// deterministic: no clock, no AI, date-only arithmetic. Every screen (participant list, participant page, Visits &
// follow-ups, Summary) uses this one function, so they always agree.
//
// Words used on screen:
//   Done        the visit happened (date entered by staff)
//   Booked      an appointment is set
//   Estimated   worked out from an actual date (for example 28 days after the previous cycle actually started)
//   Projected   worked out from another estimate or an appointment; may move once that visit happens
import type { Content, Visit, VisitKind } from "./sourceDocs";

export type VisitRecordStatus = "planned" | "booked" | "done" | "missed" | "not_done";
export type VisitRecord = {
  id: string; occurrence_key: string; visit_key: string; status: VisitRecordStatus;
  appointment_date: string | null; done_on: string | null; prep_note: string | null; reason: string | null; row_version: number;
};
export type Basis = "actual" | "booked" | "estimated" | "projected";
/** upcoming: due today or later. overdue: past its window (or appointment) and not recorded. waiting: needs a date
 *  from staff first (Day 1, end of treatment). unscheduled: no rule gives it a date (for example early termination).
 *  not_applicable: the participant's participation or treatment has ended. */
export type OccState = "done" | "missed" | "not_done" | "overdue" | "upcoming" | "waiting" | "unscheduled" | "not_applicable";
export type Occurrence = {
  key: string; visit_key: string; code: string; label: string; kind: VisitKind; cycle: number | null; repeat: number | null;
  target: string | null; window_start: string | null; window_end: string | null;
  appointment: string | null; done_on: string | null;
  /** The date to show: done date, else appointment, else target. */
  date: string | null;
  basis: Basis | null;
  state: OccState;
  appointment_outside_window: boolean;
  waiting_for: string | null;
  record: VisitRecord | null;
};
export type ParticipantSchedule = {
  occurrences: Occurrence[]; next: Occurrence | null; then: Occurrence | null; overdue: Occurrence[];
  /** What staff must enter before dates can be shown (for example "Book or record Cycle 1 Day 1"). */
  waiting: string | null;
  ended: boolean;
};

const ENDED = ["withdrawn", "screen_failed", "completed", "lost_to_follow_up"];
export const statusKeyOf = (s?: string | null) => (s ?? "").trim().toLowerCase().replace(/[\s_-]+/g, "_");

// ── Date-only helpers (YYYY-MM-DD, UTC arithmetic so time zones and daylight saving never shift a day) ──────────────
const ISO = /^\d{4}-\d{2}-\d{2}$/;
export function addDays(iso: string, n: number): string {
  if (!ISO.test(iso)) throw new Error(`Not a date: ${iso}`);
  const [y, m, d] = iso.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}
export function daysBetween(a: string, b: string): number {
  const [ay, am, ad] = a.split("-").map(Number);
  const [by, bm, bd] = b.split("-").map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86400000);
}
const minDate = (a: string, b: string) => (a < b ? a : b);
const maxDate = (a: string, b: string) => (a > b ? a : b);

/** The plan has what it needs to give dates: at least one visit with a date rule, and cycle rules when cycles exist. */
/** Part 69e: Monday of the week that holds `day` (weeks run Monday to Sunday). */
export function mondayOf(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
  return addDays(day, -((dow + 6) % 7));
}

export function scheduleReady(c: Pick<Content, "visits" | "schedule">): boolean {
  const cycles = c.visits.some((v) => v.kind === "cycle");
  if (cycles && (!c.schedule?.cycle_length_days || !c.schedule?.cycle_anchor)) return false;
  return c.visits.some((v) => v.day !== null || v.kind === "eot");
}

type Raw = Omit<Occurrence, "state" | "date" | "appointment_outside_window" | "appointment" | "done_on" | "record"> & { order: number };

export function expandSchedule(args: {
  content: Pick<Content, "visits" | "schedule">;
  participantStatus: string | null | undefined;
  records: VisitRecord[];
  today: string;
  /** Safety cap on generated occurrences (full schedule view). */
  limit?: number;
}): ParticipantSchedule {
  const { content, records, today } = args;
  const limit = args.limit ?? 80;
  const status = statusKeyOf(args.participantStatus);
  const ended = ENDED.includes(status);
  const inFollowUp = status === "follow_up";
  const rec = new Map(records.map((r) => [r.occurrence_key, r]));
  const recDate = (key: string) => { const r = rec.get(key); return r?.done_on ?? null; };
  const recAppt = (key: string) => { const r = rec.get(key); return r && r.status !== "done" ? r.appointment_date : null; };
  const s = content.schedule ?? {};
  const kind = (v: Visit): VisitKind => v.kind ?? "fixed";
  const visits = content.visits;
  const fixed = visits.filter((v) => kind(v) === "fixed");
  const cycle = visits.filter((v) => kind(v) === "cycle" && v.day !== null && v.day >= 1).sort((a, b) => a.day! - b.day!);
  const eot = visits.find((v) => kind(v) === "eot") ?? null;
  const fu = visits.filter((v) => kind(v) === "follow_up" && v.day !== null && v.day >= 1).sort((a, b) => a.day! - b.day!);
  const L = s.cycle_length_days ?? null;
  const cyclesOk = cycle.length > 0 && !!L && !!s.cycle_anchor;
  const raws: Raw[] = [];
  let order = 0;
  const win = (target: string | null, v: Visit) => target ? { window_start: addDays(target, -v.window_before), window_end: addDays(target, v.window_after) } : { window_start: null, window_end: null };

  // ── Study Day 1 ────────────────────────────────────────────────────────────────────────────────────────────────
  // The first Day 1 visit: Cycle 1's first visit if the plan has cycles, else the fixed visit on day 1 (or the first
  // positive day). Its actual date (or, until then, its appointment) fixes Day 1.
  const cycleStart = cycle[0] ?? null;
  const fixedPositive = fixed.filter((v) => v.day !== null && v.day >= 1).sort((a, b) => a.day! - b.day!);
  const anchorVisit: { visit: Visit; key: string; day: number } | null = cycleStart && cyclesOk
    ? { visit: cycleStart, key: `C1.${cycleStart.key}`, day: cycleStart.day! }
    : fixedPositive[0] ? { visit: fixedPositive[0], key: `V.${fixedPositive[0].key}`, day: fixedPositive[0].day! } : null;
  let day1: string | null = null;
  let day1Basis: Basis | null = null;
  if (anchorVisit) {
    const done = recDate(anchorVisit.key);
    const appt = recAppt(anchorVisit.key);
    const d = done ?? appt;
    if (d) { day1 = addDays(d, -(anchorVisit.day - 1)); day1Basis = done ? "estimated" : "projected"; }
  }
  const anchorLabel = anchorVisit ? (anchorVisit.key.startsWith("C1.") ? `Cycle 1 · ${anchorVisit.visit.name}` : anchorVisit.visit.name) : null;

  // ── Fixed study-day visits ───────────────────────────────────────────────────────────────────────────────────
  for (const v of fixed) {
    const key = `V.${v.key}`;
    const isAnchor = anchorVisit?.key === key;
    let target: string | null = null;
    if (v.day !== null && day1 && !isAnchor) target = addDays(day1, v.day >= 1 ? v.day - 1 : v.day);
    raws.push({ key, visit_key: v.key, code: v.code, label: v.name, kind: "fixed", cycle: null, repeat: null, target, ...win(target, v),
      basis: target ? day1Basis : null, waiting_for: v.day === null ? null : isAnchor || !day1 ? (isAnchor ? null : anchorLabel) : null, order: order++ });
  }

  // ── Cycles ─────────────────────────────────────────────────────────────────────────────────────────────────────
  const eotDone = eot ? recDate(`V.${eot.key}`) : null;
  const treatmentOver = ended || inFollowUp || !!eotDone;
  const stopAt = eotDone ?? (treatmentOver ? today : null);
  if (cyclesOk && cycleStart) {
    const sd = cycleStart.day!;
    const maxCycles = s.max_cycles ?? 200;
    // Generate until the cycles are well past today (or past the last recorded one), the stop rule, or the cap.
    const lastRecorded = [...rec.values()].filter((r) => r.occurrence_key.startsWith("C")).reduce<string | null>((m, r) => {
      const d = r.done_on ?? r.appointment_date; return d && (!m || d > m) ? d : m;
    }, null);
    const horizon = addDays(maxDate(today, lastRecorded ?? today), 3 * L! + 1);
    let prevStart: { date: string; actual: boolean } | null = null;
    for (let n = 1; n <= maxCycles && raws.length < limit; n++) {
      const startKey = `C${n}.${cycleStart.key}`;
      // This cycle's start target.
      let startTarget: string | null = null;
      let startBasis: Basis | null = null;
      if (n === 1) { startTarget = null; } // Cycle 1's start is the Day 1 anchor itself: no computed target.
      else if (s.cycle_anchor === "planned") {
        if (day1) { startTarget = addDays(day1, (sd - 1) + (n - 1) * L!); startBasis = day1Basis; }
      } else if (prevStart) {
        startTarget = addDays(prevStart.date, L!); startBasis = prevStart.actual ? "estimated" : "projected";
      }
      const startDone = recDate(startKey);
      const startAppt = recAppt(startKey);
      const startRef = startDone ?? startTarget ?? (n === 1 ? startAppt : null);
      const refActual = !!startDone;
      if (!startRef && n > 1) break; // nothing to count from yet
      if (stopAt && startTarget && startTarget > stopAt && !rec.has(startKey)) break;
      if (startTarget && startTarget > horizon && !rec.has(startKey)) break;
      for (const v of cycle) {
        const key = `C${n}.${v.key}`;
        let target: string | null;
        let basis: Basis | null;
        if (v === cycleStart) { target = startTarget; basis = startBasis; }
        else if (startRef) { target = addDays(startRef, v.day! - sd); basis = refActual ? "estimated" : "projected"; }
        else { target = null; basis = null; }
        raws.push({ key, visit_key: v.key, code: v.code, label: `Cycle ${n} · ${v.name}`, kind: "cycle", cycle: n, repeat: null, target, ...win(target, v),
          basis, waiting_for: !target && n === 1 && v !== cycleStart ? anchorLabel : null, order: order++ });
      }
      prevStart = startRef ? { date: startRef, actual: refActual } : null;
    }
  }

  // ── End of treatment and follow-up ───────────────────────────────────────────────────────────────────────────
  if (eot) {
    raws.push({ key: `V.${eot.key}`, visit_key: eot.key, code: eot.code, label: eot.name, kind: "eot", cycle: null, repeat: null,
      target: null, window_start: null, window_end: null, basis: null, waiting_for: null, order: order++ });
  }
  if (eot && fu.length) {
    const base = eotDone;
    const every = s.follow_up_every_days ?? null;
    fu.forEach((v, i) => {
      const last = i === fu.length - 1;
      const times = last && every ? (s.follow_up_max ?? 40) : 1;
      for (let k = 1; k <= times && raws.length < limit; k++) {
        const key = `F${k}.${v.key}`;
        const target = base ? addDays(base, v.day! + (k - 1) * (every ?? 0)) : null;
        if (base && target && k > 1 && target > addDays(today, 3 * (every ?? 0) + 1) && !rec.has(key)) break;
        raws.push({ key, visit_key: v.key, code: v.code, label: times > 1 ? `${v.name} #${k}` : v.name, kind: "follow_up", cycle: null, repeat: times > 1 ? k : null,
          target, ...win(target, v), basis: target ? "estimated" : null, waiting_for: base ? null : eot.name, order: order++ });
        if (!base) break;
      }
    });
  }

  // ── States ────────────────────────────────────────────────────────────────────────────────────────────────────
  const occurrences: Occurrence[] = raws.map((o) => {
    const r = rec.get(o.key) ?? null;
    const appointment = r?.appointment_date ?? null;
    const done_on = r?.status === "done" ? r.done_on : null;
    const shownDate = done_on ?? (r?.status === "booked" || r?.status === "planned" ? appointment : null) ?? o.target;
    const outside = !!(appointment && o.window_start && o.window_end && (appointment < o.window_start || appointment > o.window_end));
    let state: OccState;
    let basis: Basis | null = o.basis;
    if (r?.status === "done") { state = "done"; basis = "actual"; }
    else if (r?.status === "missed") state = "missed";
    else if (r?.status === "not_done") state = "not_done";
    else if (ended) state = "not_applicable";
    // A before-Day-1 visit (screening, baseline) with nothing recorded is not due once Day 1 has happened.
    else if (o.kind === "fixed" && day1Basis === "estimated" && o.target && day1 && o.target < day1 && !appointment) state = "not_applicable";
    else if (treatmentOver && o.kind === "cycle" && !appointment) state = "not_applicable";
    else if (treatmentOver && o.kind === "fixed" && !appointment && !(o.target && stopAt && o.target <= stopAt)) state = "not_applicable";
    else if (!shownDate) {
      // End of treatment and follow-ups wait for a date only once the participant is in follow-up.
      if (o.kind === "eot" || o.kind === "follow_up") state = inFollowUp ? "waiting" : "unscheduled";
      else state = o.waiting_for || o.key === anchorVisit?.key || (o.kind === "cycle" && o.cycle === 1) ? "waiting" : "unscheduled";
    }
    else {
      if (appointment && r?.status === "booked") basis = "booked";
      const dueBy = appointment && r?.status === "booked" ? maxDate(appointment, o.window_end ?? appointment) : (o.window_end ?? o.target!);
      state = dueBy < today ? "overdue" : "upcoming";
    }
    const waiting_for = state === "waiting"
      ? (o.kind === "eot" ? "end of treatment date" : o.waiting_for ?? o.label)
      : null;
    return { key: o.key, visit_key: o.visit_key, code: o.code, label: o.label, kind: o.kind, cycle: o.cycle, repeat: o.repeat,
      target: o.target, window_start: o.window_start, window_end: o.window_end, appointment, done_on, date: shownDate, basis, state,
      appointment_outside_window: outside, waiting_for, record: r, _order: o.order } as Occurrence & { _order: number };
  });

  const byDate = (a: Occurrence & { _order?: number }, b: Occurrence & { _order?: number }) =>
    (a.date ?? "9999") < (b.date ?? "9999") ? -1 : (a.date ?? "9999") > (b.date ?? "9999") ? 1 : (a._order ?? 0) - (b._order ?? 0);
  const upcoming = occurrences.filter((o) => o.state === "upcoming").sort(byDate);
  const overdue = occurrences.filter((o) => o.state === "overdue").sort(byDate);
  const firstWaiting = occurrences.find((o) => o.state === "waiting") ?? null;
  const waiting = upcoming.length || ended ? null
    : firstWaiting ? (firstWaiting.kind === "eot" ? `Enter the ${firstWaiting.label.toLowerCase()} date` : `Book or record ${firstWaiting.waiting_for ?? firstWaiting.label}`)
    : null;
  const all = [...occurrences].sort(byDate).map((o) => { const { _order, ...rest } = o as Occurrence & { _order?: number }; void _order; return rest; });
  return {
    occurrences: all,
    next: upcoming[0] ? strip(upcoming[0]) : null,
    then: upcoming[1] ? strip(upcoming[1]) : null,
    overdue: overdue.map(strip),
    waiting,
    ended,
  };
}
const strip = (o: Occurrence): Occurrence => { const { _order, ...rest } = o as Occurrence & { _order?: number }; void _order; return rest; };

/** Is a date inside the occurrence's window? (No window = inside.) */
export function insideWindow(o: Pick<Occurrence, "window_start" | "window_end">, date: string): boolean {
  if (o.window_start && date < o.window_start) return false;
  if (o.window_end && date > o.window_end) return false;
  return true;
}

/** Short words for a date's basis, for labels next to dates. */
export const BASIS_LABEL: Record<Basis, string> = { actual: "Done", booked: "Booked", estimated: "Estimated", projected: "Projected" };

export { minDate as earlierDate };
