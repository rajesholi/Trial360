// Participant360 study schedules (Part 47, docs/part47-plan.md): window times, checks and plain-English summaries.
// Same rules as the database (p360_window, p360_build_windows, p360_save_schedule in
// supabase/migrations/20261223000001_part47_p360_schedules.sql); tests/fixtures/p360-schedule-cases.json runs
// against both.

export type Frequency = "once" | "daily" | "weekly" | "every_n_days";
export type Schedule = {
  frequency: Frequency;
  repeat_every_days: number | null;
  occurrences: number;
  start_day: number;
  open_time: string; // "HH:MM" local
  window_hours: number;
  default_timezone: string;
};
export type Window = { occurrence: number; start: Date; end: Date };

export const MAX_OCCURRENCES = 400;
export const BURDEN_WARNING_MINUTES = 30;

export const everyDays = (s: Pick<Schedule, "frequency" | "repeat_every_days">): number | null =>
  s.frequency === "daily" ? 1 : s.frequency === "weekly" ? 7 : s.frequency === "once" ? null : s.repeat_every_days;

export function validTimezone(tz: string): boolean {
  try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return true; } catch { return false; }
}

/** Problems with a schedule, in plain English (the database refuses the same things). */
export function scheduleProblems(s: Schedule): string[] {
  const out: string[] = [];
  const every = everyDays(s);
  if (!Number.isInteger(s.occurrences) || s.occurrences < 1 || s.occurrences > MAX_OCCURRENCES) out.push(`Number of windows must be 1 to ${MAX_OCCURRENCES}.`);
  if (s.frequency === "once" && s.occurrences !== 1) out.push("A one-time questionnaire has exactly one window.");
  if (!Number.isInteger(s.start_day) || s.start_day < 0 || s.start_day > 365) out.push("The first window must be 0 to 365 days after enrolment.");
  if (!Number.isInteger(s.window_hours) || s.window_hours < 1 || s.window_hours > 48) out.push("A window stays open 1 to 48 hours.");
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(s.open_time)) out.push("Opening time must look like 18:00.");
  if (!validTimezone(s.default_timezone)) out.push("Choose a valid time zone.");
  if (s.frequency !== "once") {
    if (!every || !Number.isInteger(every) || every < 1 || every > 90) out.push("Repeat every 1 to 90 days.");
    else if (s.window_hours > every * 24) out.push("A window can't stay open past the start of the next one.");
  }
  return out;
}

// ── Time zones without a library: wall-clock time in a zone ↔ UTC ────────────────────────────────────────────────
function zoneParts(at: Date, tz: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(at);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return { y: get("year"), m: get("month"), d: get("day"), h: get("hour"), min: get("minute"), s: get("second") };
}

/** Offset of a zone at an instant, in minutes (local minus UTC). */
function offsetMinutes(at: Date, tz: string): number {
  const p = zoneParts(at, tz);
  return (Date.UTC(p.y, p.m - 1, p.d, p.h, p.min, p.s) - at.getTime()) / 60000;
}

/**
 * The instant when the wall clock in `tz` shows this local date and time, as Postgres "timestamp at time zone":
 * a time in the repeated autumn hour is the later of the two; a time in the spring-forward gap uses the offset from
 * before the change (so 02:30 becomes 03:30).
 */
export function zonedToUtc(date: string, time: string, tz: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  const [h, min] = time.split(":").map(Number);
  const asUtc = Date.UTC(y, m - 1, d, h, min);
  const day = 86_400_000;
  const candidates = [...new Set([offsetMinutes(new Date(asUtc - day), tz), offsetMinutes(new Date(asUtc + day), tz)])]
    .map((off) => asUtc - off * 60000);
  const valid = candidates.filter((c) => c + offsetMinutes(new Date(c), tz) * 60000 === asUtc);
  return new Date(Math.max(...(valid.length ? valid : candidates)));
}

/** Calendar date ("YYYY-MM-DD") of an instant in a time zone. */
export function localDate(at: Date, tz: string): string {
  const p = zoneParts(at, tz);
  return `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
}

function addDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}

/** Window k (1-based) for a participant enrolled at `enrolledAt`, in time zone `tz`. */
export function windowAt(s: Schedule, enrolledAt: Date, tz: string, k: number): Window {
  const anchor = localDate(enrolledAt, tz);
  const day = addDays(anchor, s.start_day + (k - 1) * (everyDays(s) ?? 0));
  const start = zonedToUtc(day, s.open_time, tz);
  return { occurrence: k, start, end: new Date(start.getTime() + s.window_hours * 3_600_000) };
}

/** All windows (or the first `limit`) for a participant. */
export function windows(s: Schedule, enrolledAt: Date, tz: string, limit = s.occurrences): Window[] {
  return Array.from({ length: Math.min(limit, s.occurrences) }, (_, i) => windowAt(s, enrolledAt, tz, i + 1));
}

/** Minutes per participant per week for a questionnaire that takes `minutes` (D23 burden check). */
export function minutesPerWeek(s: Schedule, minutes: number): number {
  const every = everyDays(s);
  if (!every) return minutes;
  return Math.round(minutes * (7 / every) * 10) / 10;
}

const pad = (n: number) => String(n).padStart(2, "0");
function addHours(time: string, hours: number): { time: string; nextDay: boolean } {
  const [h, m] = time.split(":").map(Number);
  const total = h * 60 + m + hours * 60;
  return { time: `${pad(Math.floor(total / 60) % 24)}:${pad(total % 60)}`, nextDay: total >= 24 * 60 };
}

/** "Every day for 28 days, from the day after enrolment, 18:00 to 23:59 (participant's time)". */
export function summary(s: Schedule): string {
  const every = everyDays(s);
  const close = addHours(s.open_time, s.window_hours);
  const when = `${s.open_time} to ${close.time}${close.nextDay ? " the next day" : ""}`;
  const start = s.start_day === 0 ? "on the day of enrolment" : s.start_day === 1 ? "from the day after enrolment" : `from day ${s.start_day} after enrolment`;
  if (s.frequency === "once") return `Once, ${start.replace("from ", "on ")}, ${when} (participant's local time)`;
  const how = every === 1 ? "Every day" : every === 7 ? "Every week" : `Every ${every} days`;
  const span = every === 1 ? `for ${s.occurrences} day${s.occurrences === 1 ? "" : "s"}` : `${s.occurrences} time${s.occurrences === 1 ? "" : "s"}`;
  return `${how} ${span}, ${start}, ${when} (participant's local time)`;
}
