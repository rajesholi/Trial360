// Scoring of the AI classification accuracy study (docs/validation/ai-accuracy-protocol.md §4, §6).
import { describe, expect, it } from "vitest";
import { hitAt, score, wilson, type Outcome } from "../ai-eval/metrics";

const o = (labels: string[], predicted: string[], extra: Partial<Outcome> = {}): Outcome =>
  ({ file: "f", labels, variant: "standard", predicted, confidence: 90, error: null, ...extra });

describe("accuracy study metrics", () => {
  it("counts a hit when any acceptable label is within the first k suggestions", () => {
    expect(hitAt(o(["02.01.02"], ["02.01.02", "x"]), 1)).toBe(true);
    expect(hitAt(o(["02.01.02"], ["x", "02.01.02"]), 1)).toBe(false);
    expect(hitAt(o(["02.01.02"], ["x", "y", "02.01.02"]), 3)).toBe(true);
    expect(hitAt(o(["a", "b"], ["b"]), 1)).toBe(true);      // ambiguous document: either label is correct
    expect(hitAt(o(["a"], []), 3)).toBe(false);              // an error or empty answer is a miss
  });

  it("computes the Wilson interval (reference values)", () => {
    const w = wilson(90, 100);
    expect(w.p).toBe(0.9);
    expect(w.low).toBeCloseTo(0.8256, 3);
    expect(w.high).toBeCloseTo(0.9448, 3);
    expect(wilson(0, 0)).toEqual({ p: 0, low: 0, high: 0 });
  });

  it("applies the acceptance criteria and keeps variants out of the pass decision", () => {
    const rows = [
      ...Array.from({ length: 95 }, () => o(["A"], ["A"])),
      ...Array.from({ length: 5 }, () => o(["A"], ["B", "C", "D"])),
      ...Array.from({ length: 10 }, () => o(["A"], ["Z"], { variant: "scan" })),
    ];
    const s = score(rows, new Map([["f1", ["A", "A", "A"]], ["f2", ["A", "A", "A"]]]));
    expect(s.n).toBe(100);
    expect(s.top1.p).toBe(0.95);
    expect(s.variants).toEqual([{ variant: "scan", n: 10, top1: 0, top3: 0 }]);
    expect(s.confusion).toEqual([["A → B", 5]]);
    expect(s.repeatability).toBe(100);
    expect(s.pass).toBe(true);
  });

  it("fails when an artifact type with at least 5 documents is below 60 % top-3, or repeatability is low", () => {
    const rows = [
      ...Array.from({ length: 95 }, () => o(["A"], ["A"])),
      ...Array.from({ length: 5 }, () => o(["B"], ["X"])),
    ];
    const s = score(rows, new Map([["f1", ["A", "B", "A"]]]));
    expect(s.criteria.perArtifact).toBe(false);
    expect(s.criteria.repeatability).toBe(false);
    expect(s.pass).toBe(false);
  });
});
