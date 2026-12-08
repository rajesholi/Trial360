// Scoring for the AI classification accuracy study (docs/validation/ai-accuracy-protocol.md §4, §6). Pure functions.

export type Outcome = {
  file: string; labels: string[]; variant: string; origin?: string; predicted: string[]; confidence: number | null; error: string | null;
};

export const hitAt = (o: Outcome, k: number) => o.predicted.slice(0, k).some((p) => o.labels.includes(p));

/** 95 % Wilson score interval for k successes out of n, as fractions. */
export function wilson(k: number, n: number, z = 1.96): { p: number; low: number; high: number } {
  if (n === 0) return { p: 0, low: 0, high: 0 };
  const p = k / n, z2 = z * z, d = 1 + z2 / n;
  const centre = (p + z2 / (2 * n)) / d, half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / d;
  return { p, low: Math.max(0, centre - half), high: Math.min(1, centre + half) };
}

const pct = (x: number) => Math.round(x * 1000) / 10;

export function score(rows: Outcome[], repeat: Map<string, string[]> = new Map()) {
  const base = rows.filter((r) => r.variant === "" || r.variant === "standard");
  const top1 = wilson(base.filter((r) => hitAt(r, 1)).length, base.length);
  const top3 = wilson(base.filter((r) => hitAt(r, 3)).length, base.length);

  const byArtifact = new Map<string, Outcome[]>();
  for (const r of base) { const a = r.labels[0]; byArtifact.set(a, [...(byArtifact.get(a) ?? []), r]); }
  const artifacts = [...byArtifact.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([artifact, rs]) => ({
    artifact, n: rs.length, top1: pct(rs.filter((r) => hitAt(r, 1)).length / rs.length), top3: pct(rs.filter((r) => hitAt(r, 3)).length / rs.length),
  }));

  const variants = [...new Set(rows.map((r) => r.variant).filter((v) => v && v !== "standard"))].sort().map((v) => {
    const rs = rows.filter((r) => r.variant === v);
    return { variant: v, n: rs.length, top1: pct(rs.filter((r) => hitAt(r, 1)).length / rs.length), top3: pct(rs.filter((r) => hitAt(r, 3)).length / rs.length) };
  });

  const confusion = new Map<string, number>();
  for (const r of base) if (!hitAt(r, 1) && r.predicted[0]) { const k = `${r.labels[0]} → ${r.predicted[0]}`; confusion.set(k, (confusion.get(k) ?? 0) + 1); }

  const bands = [[0, 49], [50, 79], [80, 100]].map(([lo, hi]) => {
    const rs = base.filter((r) => r.confidence != null && r.confidence >= lo && r.confidence <= hi);
    return { band: `${lo}–${hi}`, n: rs.length, top1: rs.length ? pct(rs.filter((r) => hitAt(r, 1)).length / rs.length) : null };
  });

  // Repeatability: share of repeated documents whose top-1 answer was the same in every run.
  const reps = [...repeat.values()];
  const repeatability = reps.length ? pct(reps.filter((runs) => runs.length > 1 && runs.every((x) => x === runs[0])).length / reps.length) : null;

  const outside = rows.filter((r) => r.error === "outside taxonomy").length;
  const criteria = {
    top3: top3.p >= 0.9 && top3.low >= 0.85,
    top1: top1.p >= 0.8,
    perArtifact: artifacts.filter((a) => a.n >= 5).every((a) => a.top3 >= 60),
    outside: outside === 0,
    repeatability: repeatability != null && repeatability >= 90,
  };
  return {
    n: base.length, top1, top3, artifacts, variants, confusion: [...confusion.entries()].sort((a, b) => b[1] - a[1]),
    bands, repeatability, errors: rows.filter((r) => r.error).map((r) => ({ file: r.file, error: r.error! })), criteria,
    pass: Object.values(criteria).every(Boolean),
  };
}
