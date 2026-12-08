// Part 60: adaptive questionnaire engine (graded response model, EAP, maximum information). Scores are checked against
// values worked out independently (closed forms, and a separate fine-grid integration).
// Requirements (Participant360 URS, docs/participant360/validation/requirements.csv): PTP-48
import { describe, expect, it } from "vitest";
import { categoryProbs, checkBank, information, nextItem, replay, score, type CatBank } from "@/lib/p360/cat";

const logistic = (x: number) => 1 / (1 + Math.exp(-x));
/** Independent EAP: trapezoid rule on -6..6, step 0.001, normal prior. */
function eap(likelihood: (t: number) => number) {
  let n = 0, m = 0, v = 0;
  for (let t = -6; t <= 6; t += 0.001) { const w = Math.exp(-0.5 * t * t) * likelihood(t); n += w; m += w * t; }
  const mean = m / n;
  for (let t = -6; t <= 6; t += 0.001) { const w = Math.exp(-0.5 * t * t) * likelihood(t); v += w * (t - mean) ** 2; }
  return { mean, sd: Math.sqrt(v / n) };
}

const bank = (over: Partial<CatBank> = {}): CatBank => ({
  items: {
    q1: { a: 1.2, b: [-2, -1, 0, 1] },
    q2: { a: 2.5, b: [-1.5, -0.5, 0.3, 1.2] },
    q3: { a: 1.8, b: [-0.5, 0.5, 1.5, 2.5] },
    q4: { a: 2.0, b: [-2.5, -1.5, -0.5, 0.5] },
    q5: { a: 0.8, b: [-1, 0, 1, 2] },
    q6: { a: 2.2, b: [0, 1, 2, 3] },
  },
  order: ["q1", "q2", "q3", "q4", "q5", "q6"], min_items: 2, max_items: 4, se_stop: 0.3, ...over,
});

describe("graded response model", () => {
  it("a binary item at its threshold is 50/50 and its information is a squared over 4", () => {
    expect(categoryProbs({ a: 1, b: [0] }, 0)).toEqual([0.5, 0.5]);
    expect(information({ a: 2, b: [0] }, 0)).toBeCloseTo(1, 10);
  });

  it("category probabilities match the closed form and add up to 1", () => {
    const it5 = { a: 1.5, b: [-1, 0, 1, 2] };
    const p = categoryProbs(it5, 0.4);
    const star = [1, ...it5.b.map((b) => logistic(1.5 * (0.4 - b))), 0];
    p.forEach((x, k) => expect(x).toBeCloseTo(star[k] - star[k + 1], 12));
    expect(p.reduce((s, x) => s + x, 0)).toBeCloseTo(1, 12);
  });
});

describe("EAP score", () => {
  it("with no answers is the prior: theta 0, standard error about 1, T-score 50", () => {
    const s = score(bank(), {});
    expect(s.theta).toBeCloseTo(0, 6);
    expect(s.se).toBeCloseTo(1, 2);
    expect(s.t_score).toBe(50);
  });

  it("matches an independent integration for one binary item", () => {
    const ref = eap((t) => logistic(t));
    const s = score({ items: { x: { a: 1, b: [0] } }, order: ["x"], min_items: 1, max_items: 1, se_stop: 0.3 }, { x: 1 });
    expect(s.theta).toBeCloseTo(ref.mean, 3);
    expect(s.se).toBeCloseTo(ref.sd, 3);
  });

  it("matches an independent integration for several graded items", () => {
    const b = bank();
    const ans = { q2: 3, q3: 1, q4: 4 };
    const ref = eap((t) => Object.entries(ans).reduce((l, [id, c]) => l * categoryProbs(b.items[id], t)[c], 1));
    const s = score(b, ans);
    expect(s.theta).toBeCloseTo(ref.mean, 3);
    expect(s.se).toBeCloseTo(ref.sd, 3);
    expect(s.t_score).toBeCloseTo(50 + 10 * ref.mean, 1);
  });
});

describe("item selection and stopping", () => {
  it("starts with the most informative item at theta 0", () => {
    const b = bank();
    const best = b.order.reduce((x, y) => (information(b.items[y], 0) > information(b.items[x], 0) ? y : x));
    expect(nextItem(b, [], {})).toBe(best);
  });

  it("stops at max_items", () => {
    const b = bank({ se_stop: 0.01 });
    expect(nextItem(b, ["q1", "q2", "q3", "q4"], { q1: 2, q2: 2, q3: 2, q4: 2 })).toBeNull();
  });

  it("does not stop before min_items even when the error is already small", () => {
    const b = bank({ se_stop: 5, min_items: 2 });
    expect(nextItem(b, [], {})).not.toBeNull();
    expect(nextItem(b, ["q2"], { q2: 2 })).not.toBeNull();
    expect(nextItem(b, ["q2", "q3"], { q2: 2, q3: 2 })).toBeNull();
  });
});

describe("replay (server check)", () => {
  it("accepts the path the engine asks and scores it", () => {
    const b = bank();
    const answers: Record<string, number> = {};
    const asked: string[] = [];
    for (let id = nextItem(b, asked, answers); id; id = nextItem(b, asked, answers)) { asked.push(id); answers[id] = 3; }
    const r = replay(b, answers);
    expect(r.ok).toBe(true);
    if (r.ok) { expect(r.asked).toEqual(asked); expect(r.score).toEqual(score(b, answers)); }
  });

  it("refuses an answer to a question the test would not ask", () => {
    const b = bank();
    const first = nextItem(b, [], {})!;
    const answers: Record<string, number> = { [first]: 0 };
    const asked = [first];
    for (let id = nextItem(b, asked, answers); id; id = nextItem(b, asked, answers)) { asked.push(id); answers[id] = 0; }
    const unasked = b.order.find((x) => !asked.includes(x))!;
    expect(replay(b, { ...answers, [unasked]: 2 }).ok).toBe(false);
  });

  it("refuses answers that stop early", () => {
    const b = bank();
    const first = nextItem(b, [], {})!;
    expect(replay(b, { [first]: 1 })).toMatchObject({ ok: false });
  });
});

describe("parameter check", () => {
  const items = [{ linkId: "q1", options: 5, required: false }, { linkId: "q2", options: 3, required: true }];
  it("lists every problem", () => {
    const r = checkBank({ items: { q1: { a: 1, b: [0, -1, 1, 2] }, q2: { a: 0, b: [0] }, zz: { a: 1, b: [0] } }, min_items: 4, max_items: 3 }, items);
    expect(r.bank).toBeNull();
    expect(r.problems.join(" | ")).toMatch(/thresholds in b must go up/);
    expect(r.problems.join(" | ")).toMatch(/q2 must be optional/);
    expect(r.problems.join(" | ")).toMatch(/q2: a must be/);
    expect(r.problems.join(" | ")).toMatch(/q2: b needs 2 thresholds/);
    expect(r.problems.join(" | ")).toMatch(/zz/);
    expect(r.problems.join(" | ")).toMatch(/max_items must be at least min_items/);
  });
  it("builds the bank in question order with defaults", () => {
    const r = checkBank({ items: { q1: { a: 1, b: [-1, 0, 1, 2] }, q2: { a: 2, b: [0, 1] } }, min_items: 1, max_items: 2 }, items.map((i) => ({ ...i, required: false })));
    expect(r.problems).toEqual([]);
    expect(r.bank).toMatchObject({ order: ["q1", "q2"], min_items: 1, max_items: 2, se_stop: 0.3 });
  });
});
