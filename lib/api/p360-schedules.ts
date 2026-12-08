// Participant360 study schedules: shared route helpers (Part 47, docs/part47-plan.md). The TypeScript checks give
// plain-English problems first; the database function checks again and decides.
import { z } from "zod";
import { invalidRequest } from "./http";
import { scheduleProblems } from "../p360/schedule";

export const scheduleSchema = z.object({
  study_id: z.string().uuid(),
  instrument_version_id: z.string().uuid(),
  label: z.string().trim().max(200).nullish(),
  frequency: z.enum(["once", "daily", "weekly", "every_n_days"]),
  repeat_every_days: z.number().int().nullable(),
  occurrences: z.number().int(),
  start_day: z.number().int(),
  open_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  window_hours: z.number().int(),
  default_timezone: z.string().min(1).max(80),
  // Part 49: a missed window of this schedule creates a suggested protocol deviation in Site360.
  missed_is_deviation: z.boolean().default(false),
});
export type ScheduleBody = z.infer<typeof scheduleSchema>;

export function checkSchedule(b: ScheduleBody) {
  const problems = scheduleProblems(b);
  if (problems.length) throw invalidRequest(problems[0], { problems });
}

export const scheduleArgs = (id: string | null, b: ScheduleBody) => ({
  p_schedule: id, p_study: b.study_id, p_version: b.instrument_version_id, p_label: b.label ?? null, p_frequency: b.frequency,
  p_repeat_every_days: b.repeat_every_days, p_occurrences: b.occurrences, p_start_day: b.start_day, p_open_time: b.open_time,
  p_window_hours: b.window_hours, p_default_timezone: b.default_timezone, p_missed_is_deviation: b.missed_is_deviation,
});

