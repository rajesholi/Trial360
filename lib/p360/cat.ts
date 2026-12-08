// Part 60 (D32): adaptive questionnaires (computerised adaptive testing, CAT). Pure functions, used the same way in the
// browser (to pick the next question) and on the server (to check the answers and score them), so both always agree.
//
// Model: graded response model (Samejima). Each item has a discrimination a > 0 and ordered thresholds b1 < ... < bk-1
// for its k answer categories, in the order of the item's answer options. Score: expected a posteriori (EAP) theta
// with a standard normal prior on a fixed grid (-4 to 4, step 0.05). Next item: the unused item with the most Fisher
// information at the current theta (ties: bank order). Stop: standard error <= se_stop once min_items are answered,
// or max_items reached, or the bank is used up. T-score = 50 + 10 x theta.
// The first item is the one with the most information at theta 0, so the whole path is decided by the answers: the
// server replays it from the answers alone.

export const CAT_ENGINE = "grm-eap-v1";

export type CatItem = { a: number; b: number[] };
export type CatBank = { items: Record<string, CatItem>; order: string[]; min_items: number; max_items: number; se_stop: number };
export type CatAnswers = Record<string, number>; // linkId -> category index (0-based)
export type CatScore = { theta: number; se: number; t_score: number };

const GRID: number[] = Array.from({ length: 161 }, (_, i) => -4 + i * 0.05);
const PRIOR: number[] = GRID.map((t) => Math.exp(-0.5 * t * t));

const logistic = (x: number) => 1 / (1 + Math.exp(-x));

/** Probability of each category at theta. */
export function categoryProbs(item: CatItem, theta: number): number[] {
  const star = [1, ...item.b.map((b) => logistic(item.a * (theta - b))), 0]; // P(X >= k)
  return Array.from({ length: item.b.length + 1 }, (_, k) => Math.max(star[k] - star[k + 1], 1e-12));
}

/** Fisher information of a graded response item at theta. */
export function information(item: CatItem, theta: number): number {
  const star = [1, ...item.b.map((b) => logistic(item.a * (theta - b))), 0];
  let info = 0;
  for (let k = 0; k <= item.b.length; k++) {
    const p = Math.max(star[k] - star[k + 1], 1e-12);
    const d = item.a * (star[k] * (1 - star[k]) - star[k + 1] * (1 - star[k + 1]));
    info += (d * d) / p;
  }
  return info;
}

/** EAP score and posterior standard deviation from the answers given so far. */
export function score(bank: CatBank, answers: CatAnswers): CatScore {
  const post = PRIOR.slice();
  for (const [id, cat] of Object.entries(answers)) {
    const item = bank.items[id];
    if (!item) continue;
    for (let g = 0; g < GRID.length; g++) post[g] *= categoryProbs(item, GRID[g])[cat];
  }
  const total = post.reduce((s, p) => s + p, 0);
  const theta = post.reduce((s, p, g) => s + p * GRID[g], 0) / total;
  const se = Math.sqrt(post.reduce((s, p, g) => s + p * (GRID[g] - theta) ** 2, 0) / total);
  return { theta: round(theta, 4), se: round(se, 4), t_score: round(50 + 10 * theta, 1) };
}
const round = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;

/** The next item to ask, or null when the test should stop. */
export function nextItem(bank: CatBank, asked: string[], answers: CatAnswers): string | null {
  if (asked.length >= bank.max_items) return null;
  const s = score(bank, answers);
  if (asked.length >= bank.min_items && s.se <= bank.se_stop) return null;
  let best: string | null = null;
  let bestInfo = -1;
  for (const id of bank.order) {
    if (asked.includes(id)) continue;
    const i = information(bank.items[id], s.theta);
    if (i > bestInfo + 1e-12) { best = id; bestInfo = i; }
  }
  return best;
}

/**
 * Replays the test from the answers alone. ok when exactly the items the engine would ask were answered, in an order
 * it can reproduce, and it would stop there. Returns the path and the score.
 */
export function replay(bank: CatBank, answers: CatAnswers): { ok: true; asked: string[]; score: CatScore } | { ok: false; problem: string } {
  const asked: string[] = [];
  const given: CatAnswers = {};
  for (;;) {
    const next = nextItem(bank, asked, given);
    if (next === null) break;
    if (!(next in answers)) return { ok: false, problem: `the next question (${next}) was not answered` };
    asked.push(next);
    given[next] = answers[next];
  }
  const extra = Object.keys(answers).filter((k) => !asked.includes(k));
  if (extra.length) return { ok: false, problem: `answers given to questions the test did not ask (${extra.join(", ")})` };
  return { ok: true, asked, score: score(bank, given) };
}

/** Checks parameters against the questionnaire's choice questions. Returns problems (empty = fine). */
export function checkBank(raw: unknown, choiceItems: { linkId: string; options: number; required: boolean }[]): { bank: CatBank | null; problems: string[] } {
  const problems: string[] = [];
  const r = (raw ?? {}) as Record<string, unknown>;
  const num = (v: unknown, lo: number, hi: number, name: string, int = false) => {
    if (typeof v !== "number" || !Number.isFinite(v) || v < lo || v > hi || (int && !Number.isInteger(v))) { problems.push(`${name} must be ${int ? "a whole number" : "a number"} from ${lo} to ${hi}.`); return lo; }
    return v;
  };
  const min = num(r.min_items ?? 4, 1, 50, "min_items", true);
  const max = num(r.max_items ?? 12, 1, 100, "max_items", true);
  const se = num(r.se_stop ?? 0.3, 0.1, 1, "se_stop");
  if (max < min) problems.push("max_items must be at least min_items.");
  const params = (r.items ?? {}) as Record<string, unknown>;
  if (typeof params !== "object" || Array.isArray(params)) problems.push("items must be an object of question id -> { a, b }.");
  const items: Record<string, CatItem> = {};
  for (const q of choiceItems) {
    const p = params[q.linkId] as { a?: unknown; b?: unknown } | undefined;
    if (!p) { problems.push(`Question ${q.linkId} has no parameters.`); continue; }
    if (q.required) problems.push(`Question ${q.linkId} must be optional: an adaptive test asks only some questions.`);
    const a = typeof p.a === "number" && p.a > 0 && p.a <= 10 ? p.a : (problems.push(`Question ${q.linkId}: a must be a number above 0 and up to 10.`), 1);
    const b = Array.isArray(p.b) && p.b.every((x) => typeof x === "number" && Number.isFinite(x)) ? (p.b as number[]) : [];
    if (b.length !== q.options - 1) problems.push(`Question ${q.linkId}: b needs ${q.options - 1} thresholds (one fewer than its ${q.options} answers).`);
    else if (b.some((x, i) => i > 0 && x <= b[i - 1])) problems.push(`Question ${q.linkId}: thresholds in b must go up.`);
    items[q.linkId] = { a, b };
  }
  for (const id of Object.keys(params)) if (!choiceItems.some((q) => q.linkId === id)) problems.push(`Parameters given for ${id}, which is not a choice question of this questionnaire.`);
  if (!choiceItems.length) problems.push("An adaptive questionnaire needs choice questions.");
  if (max > choiceItems.length && choiceItems.length) problems.push(`max_items (${max}) is more than the ${choiceItems.length} questions in the bank.`);
  return problems.length ? { bank: null, problems } : { bank: { items, order: choiceItems.map((q) => q.linkId), min_items: min, max_items: max, se_stop: se }, problems };
}
