// Part 69b: the visit schedule engine (lib/site360/visitSchedule.ts). Worked examples from the CRC brief (T-04 to
// T-07), calendar edges (T-21), overdue kept visible (T-22), stop rules, follow-up, schedule-only approval.
import { describe, expect, it } from "vitest";
import { addDays, daysBetween, expandSchedule, insideWindow, scheduleReady, type VisitRecord } from "@/lib/site360/visitSchedule";
import { contentProblems, isScheduleOnly, scheduleProblems, timingText, type Content } from "@/lib/site360/sourceDocs";

const cyclePlan = (L: number, anchor: "previous_actual" | "planned", extra: Partial<Content> = {}): Content => ({
  schedule: { cycle_length_days: L, cycle_anchor: anchor, max_cycles: null },
  visits: [
    { key: "scr", code: "SCR", name: "Screening", kind: "fixed", day: -14, window_before: 14, window_after: 0, assessments: [] },
    { key: "d1", code: "D1", name: "Day 1", kind: "cycle", day: 1, window_before: 3, window_after: 3, assessments: [] },
  ],
  assessments: [],
  ...extra,
});
let n = 0;
const rec = (occurrence_key: string, over: Partial<VisitRecord>): VisitRecord => ({
  id: `r${++n}`, occurrence_key, visit_key: occurrence_key.split(".")[1], status: "done", appointment_date: null, done_on: null,
  prep_note: null, reason: null, row_version: 1, ...over,
});
const done = (key: string, date: string) => rec(key, { status: "done", done_on: date });
const run = (content: Content, records: VisitRecord[], today: string, status = "active") =>
  expandSchedule({ content, participantStatus: status, records, today });
const at = (s: ReturnType<typeof run>, key: string) => s.occurrences.find((o) => o.key === key)!;

describe("dates", () => {
  it("adds days across month, year, leap day and daylight-saving changes (T-21)", () => {
    expect(addDays("2026-12-06", 28)).toBe("2027-01-03");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2027-02-28", 1)).toBe("2027-03-01");
    expect(addDays("2026-03-07", 1)).toBe("2026-03-08"); // US daylight saving starts 2026-03-08
    expect(addDays("2026-11-01", 1)).toBe("2026-11-02"); // and ends 2026-11-01
    expect(addDays("2027-01-03", -28)).toBe("2026-12-06");
    expect(daysBetween("2026-12-06", "2027-01-03")).toBe(28);
    expect(() => addDays("12/06/2026", 1)).toThrow();
  });
});

describe("rolling cycles counted from the previous actual start", () => {
  const plan = cyclePlan(28, "previous_actual");
  it("28-day cycle, C1D1 done Dec 6 → C2 estimated Jan 3, C3 projected Jan 31 (T-04)", () => {
    const s = run(plan, [done("C1.d1", "2026-12-06")], "2026-12-07");
    expect(s.next).toMatchObject({ key: "C2.d1", label: "Cycle 2 · Day 1", date: "2027-01-03", basis: "estimated", window_start: "2026-12-31", window_end: "2027-01-06" });
    expect(s.then).toMatchObject({ key: "C3.d1", date: "2027-01-31", basis: "projected" });
    expect(at(s, "C1.d1")).toMatchObject({ state: "done", basis: "actual", date: "2026-12-06" });
  });
  it("C2 done late on Jan 5 → C3 Feb 2 (estimated), C4 Mar 2 (projected); the actual C2 date is kept (T-05)", () => {
    const s = run(plan, [done("C1.d1", "2026-12-06"), done("C2.d1", "2027-01-05")], "2027-01-06");
    expect(s.next).toMatchObject({ key: "C3.d1", date: "2027-02-02", basis: "estimated" });
    expect(s.then).toMatchObject({ key: "C4.d1", date: "2027-03-02", basis: "projected" });
    expect(at(s, "C2.d1")).toMatchObject({ state: "done", date: "2027-01-05" });
  });
  it("15-day cycle from Dec 6 → Dec 21, then Jan 5 (T-07)", () => {
    const s = run(cyclePlan(15, "previous_actual"), [done("C1.d1", "2026-12-06")], "2026-12-06");
    expect([s.next?.date, s.then?.date]).toEqual(["2026-12-21", "2027-01-05"]);
  });
});

describe("cycles counted from the planned start", () => {
  it("a late C2 doesn't move C3 (T-06)", () => {
    const s = run(cyclePlan(28, "planned"), [done("C1.d1", "2026-12-06"), done("C2.d1", "2027-01-05")], "2027-01-06");
    expect(s.next).toMatchObject({ key: "C3.d1", date: "2027-01-31", basis: "estimated" });
    expect(s.then).toMatchObject({ key: "C4.d1", date: "2027-02-28" });
  });
});

describe("visits within a cycle and fixed study days", () => {
  const plan: Content = {
    schedule: { cycle_length_days: 21, cycle_anchor: "previous_actual" },
    visits: [
      { key: "d1", code: "D1", name: "Day 1", kind: "cycle", day: 1, window_before: 0, window_after: 1, assessments: [] },
      { key: "d8", code: "D8", name: "Day 8", kind: "cycle", day: 8, window_before: 1, window_after: 1, assessments: [] },
      { key: "w12", code: "W12", name: "Week 12 scan", kind: "fixed", day: 85, window_before: 7, window_after: 7, assessments: [] },
      { key: "et", code: "ET", name: "Early termination", kind: "fixed", day: null, window_before: 0, window_after: 0, assessments: [] },
    ],
    assessments: [],
  };
  it("Day 8 counts from that cycle's Day 1; fixed Day 85 counts from study Day 1", () => {
    const s = run(plan, [done("C1.d1", "2026-12-01")], "2026-12-02");
    expect(s.next).toMatchObject({ key: "C1.d8", date: "2026-12-08", basis: "estimated" });
    expect(s.then).toMatchObject({ key: "C2.d1", date: "2026-12-22" });
    expect(at(s, "C2.d8")).toMatchObject({ date: "2026-12-29", basis: "projected" });
    expect(at(s, "V.w12")).toMatchObject({ target: "2027-02-23", window_start: "2027-02-16", window_end: "2027-03-02" });
    expect(at(s, "V.et").state).toBe("unscheduled");
  });
  it("an appointment shows as Booked and an appointment outside the window is flagged", () => {
    const s = run(plan, [done("C1.d1", "2026-12-01"), rec("C1.d8", { status: "booked", appointment_date: "2026-12-12" })], "2026-12-02");
    expect(s.next).toMatchObject({ key: "C1.d8", date: "2026-12-12", basis: "booked", appointment_outside_window: true, target: "2026-12-08" });
    expect(insideWindow(s.next!, "2026-12-09")).toBe(true);
    expect(insideWindow(s.next!, "2026-12-12")).toBe(false);
  });
});

describe("overdue and waiting", () => {
  const plan = cyclePlan(28, "previous_actual");
  it("a visit past its window stays visible as overdue while the next ones show (T-22)", () => {
    const s = run(plan, [done("C1.d1", "2026-12-06")], "2027-01-10");
    expect(s.overdue.map((o) => o.key)).toEqual(["C2.d1"]);
    expect(at(s, "V.scr").state).toBe("not_applicable"); // screening isn't due after Day 1
    expect(s.next).toMatchObject({ key: "C3.d1", basis: "projected" });
  });
  it("missed is kept as missed, and the schedule carries on from the estimate", () => {
    const s = run(plan, [done("C1.d1", "2026-12-06"), rec("C2.d1", { status: "missed", reason: "Hospitalised" })], "2027-01-10");
    expect(at(s, "C2.d1").state).toBe("missed");
    expect(s.overdue).toHaveLength(0);
  });
  it("before Day 1 there are no invented dates, only what to enter (T-09)", () => {
    const s = run(plan, [], "2026-12-06", "enrolled");
    expect(s.next).toBeNull();
    expect(s.waiting).toBe("Book or record Cycle 1 · Day 1");
    expect(s.occurrences.every((o) => o.target === null)).toBe(true);
  });
  it("a booked Day 1 gives projected dates", () => {
    const s = run(plan, [rec("C1.d1", { status: "booked", appointment_date: "2026-12-10" })], "2026-12-06", "enrolled");
    expect(s.next).toMatchObject({ key: "C1.d1", date: "2026-12-10", basis: "booked" });
    expect(s.then).toMatchObject({ key: "C2.d1", date: "2027-01-07", basis: "projected" });
  });
  it("needs cycle rules before any cycle date (no defaults)", () => {
    const bad = cyclePlan(28, "previous_actual", { schedule: { cycle_length_days: 28, cycle_anchor: null } });
    expect(scheduleReady(bad)).toBe(false);
    expect(run(bad, [done("C1.d1", "2026-12-06")], "2026-12-07").next).toBeNull();
    expect(scheduleProblems(bad)).toContain("Choose what the next cycle counts from (Schedule rules)");
  });
});

describe("stop rules and follow-up (T-10)", () => {
  const plan: Content = {
    schedule: { cycle_length_days: 28, cycle_anchor: "previous_actual", max_cycles: 2, follow_up_every_days: 90, follow_up_max: 3 },
    visits: [
      { key: "d1", code: "D1", name: "Day 1", kind: "cycle", day: 1, window_before: 3, window_after: 3, assessments: [] },
      { key: "eot", code: "EOT", name: "End of treatment", kind: "eot", day: null, window_before: 0, window_after: 0, assessments: [] },
      { key: "fu30", code: "FU30", name: "30-day safety call", kind: "follow_up", day: 30, window_before: 3, window_after: 3, assessments: [] },
      { key: "surv", code: "SURV", name: "Survival follow-up", kind: "follow_up", day: 90, window_before: 7, window_after: 7, assessments: [] },
    ],
    assessments: [],
  };
  it("stops at the maximum number of cycles", () => {
    const s = run(plan, [done("C1.d1", "2026-12-06"), done("C2.d1", "2027-01-03")], "2027-01-04");
    expect(s.occurrences.filter((o) => o.kind === "cycle")).toHaveLength(2);
    expect(s.next).toBeNull();
  });
  it("in follow-up without an EOT date: asks for it, no cycle visits are due", () => {
    const s = run(plan, [done("C1.d1", "2026-12-06")], "2027-02-01", "follow_up");
    expect(s.overdue).toHaveLength(0);
    expect(s.waiting).toBe("Enter the end of treatment date");
    expect(at(s, "C2.d1").state).toBe("not_applicable");
  });
  it("after EOT: 30-day call, then survival every 90 days up to 3 times", () => {
    const s = run(plan, [done("C1.d1", "2026-12-06"), done("V.eot", "2027-01-10")], "2027-01-11", "follow_up");
    expect(s.next).toMatchObject({ key: "F1.fu30", date: "2027-02-09", basis: "estimated" });
    expect(s.then).toMatchObject({ key: "F1.surv", label: "Survival follow-up #1", date: "2027-04-10" });
    expect(s.occurrences.filter((o) => o.visit_key === "surv").map((o) => o.date)).toEqual(["2027-04-10", "2027-07-09", "2027-10-07"]);
  });
  it("withdrawn: nothing ahead, history kept", () => {
    const s = run(plan, [done("C1.d1", "2026-12-06")], "2026-12-20", "withdrawn");
    expect(s.next).toBeNull();
    expect(s.ended).toBe(true);
    expect(at(s, "C1.d1").state).toBe("done");
    expect(s.occurrences.some((o) => o.key === "C2.d1" && o.state !== "not_applicable")).toBe(false);
    expect(s.overdue).toHaveLength(0);
  });
});

describe("plan rules (Part 68 + 69b)", () => {
  it("a schedule-only plan (no assessments) can be approved; a visit without assessments in a full plan can't", () => {
    const so = cyclePlan(28, "planned");
    expect(isScheduleOnly(so)).toBe(true);
    expect(contentProblems(so, true)).toEqual([]);
    const full: Content = { ...so, assessments: [{ key: "a1", name: "Vital signs", fields: [{ key: "f1", label: "BP", type: "text", required: true }] }] };
    full.visits = full.visits.map((v) => (v.key === "d1" ? { ...v, assessments: ["a1"] } : v));
    expect(contentProblems(full, true)).toContain("Visit SCR has no assessments");
  });
  it("checks cycle days, one EOT and follow-ups after an EOT", () => {
    const c: Content = {
      schedule: { cycle_length_days: 21, cycle_anchor: "planned" },
      visits: [
        { key: "a", code: "D22", name: "Day 22", kind: "cycle", day: 22, window_before: 0, window_after: 0, assessments: [] },
        { key: "f", code: "FU", name: "Call", kind: "follow_up", day: 30, window_before: 0, window_after: 0, assessments: [] },
      ],
      assessments: [],
    };
    const p = scheduleProblems(c);
    expect(p.join("|")).toMatch(/day 22 is after the end of a 21-day cycle/);
    expect(p.join("|")).toMatch(/add an end-of-treatment visit/);
  });
  it("describes timing by kind", () => {
    expect(timingText({ kind: "cycle", day: 8, window_before: 1, window_after: 1 })).toBe("Cycle day 8 ± 1 d");
    expect(timingText({ kind: "follow_up", day: 30, window_before: 0, window_after: 0 })).toBe("30 d after EOT");
    expect(timingText({ kind: "eot", day: null, window_before: 0, window_after: 0 })).toBe("End of treatment");
  });
});
