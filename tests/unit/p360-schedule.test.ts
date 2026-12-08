// Part 47: Participant360 schedule window times. The expected times come from Postgres (p360_window), so the
// schedule preview on screen and the windows the database creates agree, including across daylight saving.
// Requirements (Participant360 URS, docs/participant360/validation/requirements.csv): PTP-10, PTP-13, PTP-14
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { minutesPerWeek, scheduleProblems, summary, windows, zonedToUtc, type Schedule } from "@/lib/p360/schedule";

const fixture = JSON.parse(readFileSync("tests/fixtures/p360-schedule-cases.json", "utf8"));

describe("window times (shared cases with the database)", () => {
  for (const c of fixture.cases as { name: string; enrolled_at: string; tz: string; schedule: Schedule; expect: string[] }[]) {
    it(c.name, () => {
      const got = windows(c.schedule, new Date(c.enrolled_at), c.tz).map((w) => w.start.toISOString().replace(".000Z", "Z"));
      expect(got).toEqual(c.expect);
    });
  }
});

describe("zonedToUtc", () => {
  it("keeps local time across daylight saving", () => {
    expect(zonedToUtc("2027-03-13", "18:00", "America/New_York").toISOString()).toBe("2027-03-13T23:00:00.000Z");
    expect(zonedToUtc("2027-03-14", "18:00", "America/New_York").toISOString()).toBe("2027-03-14T22:00:00.000Z");
  });
});

const base: Schedule = { frequency: "daily", repeat_every_days: 1, occurrences: 28, start_day: 1, open_time: "18:00", window_hours: 6, default_timezone: "America/Chicago" };

describe("schedule checks", () => {
  it("accepts a normal daily diary", () => expect(scheduleProblems(base)).toEqual([]));
  it("refuses overlapping windows, bad times, too many windows and an unknown time zone", () => {
    expect(scheduleProblems({ ...base, window_hours: 30 })).toContain("A window can't stay open past the start of the next one.");
    expect(scheduleProblems({ ...base, open_time: "25:00" })).toContain("Opening time must look like 18:00.");
    expect(scheduleProblems({ ...base, occurrences: 401 })).toContain("Number of windows must be 1 to 400.");
    expect(scheduleProblems({ ...base, default_timezone: "Mars/Olympus" })).toContain("Choose a valid time zone.");
    expect(scheduleProblems({ ...base, frequency: "once", occurrences: 2 })).toContain("A one-time questionnaire has exactly one window.");
  });
  it("a weekly window may stay open up to 48 hours", () => {
    expect(scheduleProblems({ ...base, frequency: "weekly", repeat_every_days: 7, window_hours: 48 })).toEqual([]);
  });
});

describe("burden and summary", () => {
  it("counts minutes per participant per week", () => {
    expect(minutesPerWeek(base, 3)).toBe(21);
    expect(minutesPerWeek({ ...base, frequency: "weekly", repeat_every_days: 7 }, 10)).toBe(10);
    expect(minutesPerWeek({ ...base, frequency: "once", repeat_every_days: null, occurrences: 1 }, 15)).toBe(15);
  });
  it("describes the schedule in plain English", () => {
    expect(summary(base)).toBe("Every day for 28 days, from the day after enrolment, 18:00 to 00:00 the next day (participant's local time)");
    expect(summary({ ...base, frequency: "weekly", repeat_every_days: 7, occurrences: 4, window_hours: 48, open_time: "09:00" }))
      .toBe("Every week 4 times, from the day after enrolment, 09:00 to 09:00 the next day (participant's local time)");
  });
});
