// Part 64a: delegation status and warnings (plain-words rules shown on the delegation log).
import { describe, expect, it } from "vitest";
import { DELEGATION_TASK_CODES, delegationStatus, delegationWarnings, taskLabels } from "@/lib/site360Delegation";

const today = "2026-12-04";
const base = { ended_at: null, signed_at: "2026-12-01T10:00:00Z", effective_date: "2026-12-01", expiry_date: null };
const ok = { activeUser: true, onTeam: true, currentTraining: true };

describe("delegationStatus", () => {
  it("ended wins over everything", () => expect(delegationStatus({ ...base, ended_at: "2026-12-02T00:00:00Z", signed_at: null }, today)).toBe("Ended"));
  it("unsigned is awaiting the PI", () => expect(delegationStatus({ ...base, signed_at: null }, today)).toBe("Awaiting PI signature"));
  it("past the end date is expired", () => expect(delegationStatus({ ...base, expiry_date: "2026-12-03" }, today)).toBe("Expired"));
  it("the end date itself is still active", () => expect(delegationStatus({ ...base, expiry_date: today }, today)).toBe("Active"));
  it("a future start is not started yet", () => expect(delegationStatus({ ...base, effective_date: "2026-12-05" }, today)).toBe("Not started yet"));
  it("signed and in date is active", () => expect(delegationStatus(base, today)).toBe("Active"));
});

describe("delegationWarnings", () => {
  it("none when all is well", () => expect(delegationWarnings(base, ok, today)).toEqual([]));
  it("none once ended", () => expect(delegationWarnings({ ...base, ended_at: "x" }, { activeUser: false, onTeam: false, currentTraining: false }, today)).toEqual([]));
  it("inactive account takes priority over leaving the team", () => {
    const w = delegationWarnings(base, { activeUser: false, onTeam: false, currentTraining: true }, today);
    expect(w).toHaveLength(1);
    expect(w[0]).toMatch(/no longer active/);
  });
  it("left the team", () => expect(delegationWarnings(base, { ...ok, onTeam: false }, today)[0]).toMatch(/study team/));
  it("missing training and expiry together", () => {
    const w = delegationWarnings({ ...base, expiry_date: "2026-01-01" }, { ...ok, currentTraining: false }, today);
    expect(w.join(" ")).toMatch(/training/);
    expect(w.join(" ")).toMatch(/expired/);
  });
});

describe("task list", () => {
  it("matches the database list", () => expect(DELEGATION_TASK_CODES).toEqual(["consent", "eligibility", "medical_history", "physical_exam", "vitals",
    "ecg", "sample_collection", "sample_processing", "ip_dispensing", "ip_accountability", "ae_assessment", "crf_entry",
    "questionnaires", "scheduling", "other"]));
  it("labels, with the Other description", () => expect(taskLabels(["ip_dispensing", "other"], "Courier")).toEqual(["Dispense study drug", "Other: Courier"]));
});
