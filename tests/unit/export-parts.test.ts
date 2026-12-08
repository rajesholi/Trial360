// Fix 11 (F11-D1/D2; EXP-02): packing documents into parts.
import { describe, expect, it } from "vitest";
import { startsNewPart } from "@/lib/api/exporter";

const MB = 1048576;

/** Packs document sizes the way buildPackage does; returns the part number of each document. */
function pack(sizes: number[], limit: number): number[] {
  let part = 1, bytes = 0, files = 0;
  return sizes.map((s) => {
    if (startsNewPart(bytes, files, s, limit)) { part++; bytes = 0; files = 0; }
    bytes += s; files++;
    return part;
  });
}

describe("startsNewPart", () => {
  it("keeps adding to the open part while it fits", () => {
    expect(startsNewPart(10 * MB, 3, 5 * MB, 20 * MB)).toBe(false);
    expect(startsNewPart(15 * MB, 3, 5 * MB, 20 * MB)).toBe(false);   // exactly full is allowed
  });

  it("starts a new part when the document would not fit", () => {
    expect(startsNewPart(16 * MB, 3, 5 * MB, 20 * MB)).toBe(true);
  });

  it("never starts an empty part", () => {
    expect(startsNewPart(0, 0, 20 * MB, 20 * MB)).toBe(false);
  });

  it("refuses a document larger than any part, naming it", () => {
    expect(() => startsNewPart(0, 0, 21 * MB, 20 * MB, '"Protocol" (02.01.02)')).toThrow(/"Protocol" \(02\.01\.02\) is 21 MB, larger than the 20 MB part size/);
  });

  it("puts every document in exactly one part, in order, within the limit", () => {
    const sizes = [7, 7, 7, 3, 12, 1, 1, 20, 5].map((n) => n * MB);
    const parts = pack(sizes, 20 * MB);
    // 7+7 | 7+3 (12 more would be 22) | 12+1+1 (20 more would be 34) | 20 | 5
    expect(parts).toEqual([1, 1, 2, 2, 3, 3, 3, 4, 5]);
    for (const p of new Set(parts)) {
      expect(sizes.filter((_, i) => parts[i] === p).reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(20 * MB);
    }
    // Parts are contiguous runs of the document order.
    expect([...parts].sort((a, b) => a - b)).toEqual(parts);
  });
});
