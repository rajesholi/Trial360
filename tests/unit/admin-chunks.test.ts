// Fix 28: admin lists filter by hundreds of organisation ids; they are sent 100 at a time so the request URL stays
// short, and auth lookups run at most N at once.
import { describe, expect, it } from "vitest";
import { allRowsIn, countIn, mapLimit } from "@/lib/api/admin";

const ids = Array.from({ length: 448 }, (_, i) => `org-${i}`);

describe("allRowsIn", () => {
  it("asks for at most 100 ids per request and returns every row", async () => {
    const sizes: number[] = [];
    const out = await allRowsIn(ids, async (c, from) => {
      sizes.push(c.length);
      return { data: from === 0 ? c.map((id) => ({ id })) : [], error: null };
    });
    expect(sizes).toEqual([100, 100, 100, 100, 48]);
    expect(out.map((r) => r.id)).toEqual(ids);
  });

  it("asks nothing for an empty list", async () => {
    let calls = 0;
    expect(await allRowsIn([], async () => { calls++; return { data: [], error: null }; })).toEqual([]);
    expect(calls).toBe(0);
  });

  it("a database error fails the request", async () => {
    await expect(allRowsIn(ids, async () => ({ data: null, error: { message: "boom" } }))).rejects.toThrow("boom");
  });
});

describe("countIn", () => {
  it("adds the counts of every chunk", async () => {
    expect(await countIn(ids, async (c) => ({ count: c.length, error: null }))).toBe(448);
    expect(await countIn([], async () => ({ count: 99, error: null }))).toBe(0);
  });
});

describe("mapLimit", () => {
  it("keeps the order and never runs more than the limit at once", async () => {
    let running = 0, most = 0;
    const out = await mapLimit(Array.from({ length: 35 }, (_, i) => i), 10, async (n) => {
      running++; most = Math.max(most, running);
      await new Promise((r) => setTimeout(r, 2));
      running--;
      return n * 2;
    });
    expect(most).toBe(10);
    expect(out).toEqual(Array.from({ length: 35 }, (_, i) => i * 2));
  });
});
