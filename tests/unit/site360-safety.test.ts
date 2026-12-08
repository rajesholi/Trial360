// Part 62c: the SAE 24-hour clock (due, late, notified on time or late) and the time-left text.
import { describe, expect, it } from "vitest";
import { countsAsAe, isOpenAe, saeClock, spanText } from "@/lib/site360/safety";

const now = Date.parse("2026-12-07T12:00:00Z");
const due = "2026-12-07T18:00:00Z";

describe("saeClock", () => {
  it("is nothing for a non-serious or voided event, or one without a deadline", () => {
    expect(saeClock({ is_serious: false, sponsor_due_at: due }, now).state).toBe("none");
    expect(saeClock({ is_serious: true, status: "Voided", sponsor_due_at: due }, now).state).toBe("none");
    expect(saeClock({ is_serious: true }, now).state).toBe("none");
  });
  it("counts down, and says soon under 6 hours", () => {
    expect(saeClock({ is_serious: true, sponsor_due_at: due }, now)).toEqual({ state: "due", due, msLeft: 6 * 3600_000, soon: false });
    expect(saeClock({ is_serious: true, sponsor_due_at: due }, now + 60_000)).toMatchObject({ state: "due", soon: true });
  });
  it("is late after the deadline", () => {
    expect(saeClock({ is_serious: true, sponsor_due_at: due }, Date.parse(due) + 90 * 60_000)).toEqual({ state: "late", due, msLate: 90 * 60_000 });
  });
  it("stops when the sponsor is notified, and remembers a late report", () => {
    expect(saeClock({ is_serious: true, sponsor_due_at: due, sponsor_notified_at: "2026-12-07T17:00:00Z" }, now)).toMatchObject({ state: "notified", late: false });
    expect(saeClock({ is_serious: true, sponsor_due_at: due, sponsor_notified_at: "2026-12-07T19:00:00Z" }, now)).toMatchObject({ state: "notified", late: true });
  });
});

describe("helpers", () => {
  it("writes the time span simply", () => {
    expect(spanText(45 * 60_000)).toBe("45 min");
    expect(spanText((5 * 60 + 20) * 60_000)).toBe("5 h 20 min");
    expect(spanText((51 * 60) * 60_000)).toBe("2 d 3 h");
    expect(spanText(-5)).toBe("0 min");
  });
  it("voided events don't count; Closed and Resolved are finished", () => {
    expect(countsAsAe("Voided")).toBe(false);
    expect(isOpenAe("Open")).toBe(true);
    expect(isOpenAe("Closed")).toBe(false);
    expect(isOpenAe("Resolved")).toBe(false);
  });
});
