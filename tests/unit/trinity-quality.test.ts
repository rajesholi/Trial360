// SOP-009 §4.3 Trinity quality measures (Part 63 Phase 0, D14/D15): counted correctly, flagged at the trigger level.
import { describe, expect, it } from "vitest";
import { summariseQuality } from "@/lib/api/trinityQuality";

const ai = (text: string, lookups = 0, sources = 0) => ({ role: "ai", text, lookups: Array(lookups).fill({ tool: "x" }), sources: Array(sources).fill({ ref: "R1" }) });

describe("Trinity quality measures", () => {
  it("counts answers, models, inspection runs, feedback and answer types per organisation", () => {
    const [a, b] = summariseQuality({
      usage: [
        { org_id: "A", kind: "chat", model: "claude-opus-5-5" }, { org_id: "A", kind: "chat", model: "claude-opus-5-5" },
        { org_id: "A", kind: "chat", model: "claude-opus-4-8" }, { org_id: "A", kind: "inspection", model: "claude-opus-5-5" },
        { org_id: "B", kind: "chat", model: "claude-opus-5-5" },
      ],
      feedback: [{ org_id: "A", rating: "up" }, { org_id: "A", rating: "down" }, { org_id: "B", rating: "down" }],
      chats: [{ org_id: "A", messages: [
        ai("Hi, I'm Trinity, your AI TMF Specialist."), { role: "user", text: "q" },
        ai("The plan is Final [R1].", 2, 1),
        ai("The monitoring plan says every 8 weeks.", 1, 0),
        ai("I could not find an answer in the TMF.", 3, 0),
        ai("I can't help with that request."),
      ] }],
    });
    expect(a).toMatchObject({ org_id: "A", answers: 3, inspection_runs: 1, models: { "claude-opus-5-5": 2, "claude-opus-4-8": 1 },
      thumbs_up: 1, thumbs_down: 1, thumbs_down_rate: 0.333, stored_answers: 4, uncited_with_lookups: 1, not_found: 1, refused: 1 });
    expect(a.flags).toHaveLength(1); // 33 % thumbs-down is above the 20 % trigger
    expect(b).toMatchObject({ org_id: "B", answers: 1, thumbs_down_rate: 1 });
  });

  it("raises no flag at or below the trigger, and no rate without answers", () => {
    const [q] = summariseQuality({ usage: Array(5).fill({ org_id: "A", kind: "chat", model: "m" }), feedback: [{ org_id: "A", rating: "down" }], chats: [] });
    expect(q.thumbs_down_rate).toBe(0.2);
    expect(q.flags).toEqual([]);
    const [none] = summariseQuality({ usage: [], feedback: [{ org_id: "C", rating: "down" }], chats: [] });
    expect(none.thumbs_down_rate).toBeNull();
  });
});
