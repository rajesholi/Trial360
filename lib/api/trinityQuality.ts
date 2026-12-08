// Trinity quality measures per organisation and month, for the quarterly review in SOP-009 §4.3 (Part 63 Phase 0,
// gap item D14/D15). Read by platform admins only (GET /api/v1/admin/trinity-quality); no record content leaves here,
// only counts. Volume comes from trinity_usage (one row per answer or inspection run); feedback from trinity_feedback;
// answer-content measures from the stored chat answers of chats started in the month (answers carry no time of
// their own, so a chat's answers count in the month it started).

export type QualityInput = {
  usage: { org_id: string; kind: string; model: string | null }[];
  feedback: { org_id: string; rating: string }[];
  chats: { org_id: string; messages: unknown }[];
};

/** Thresholds that trigger an investigation (SOP-009 §4.3). */
export const TRIGGERS = { thumbsDownRate: 0.2 } as const;

const NOT_FOUND = /could not find (an answer|it|that)|cannot tell from the TMF|can'?t tell from the TMF|not in the TMF/i;
const REFUSAL = "I can't help with that request.";
const GREETING = /^Hi, I'm Trinity/;

export type OrgQuality = {
  org_id: string; answers: number; inspection_runs: number; models: Record<string, number>;
  thumbs_up: number; thumbs_down: number; thumbs_down_rate: number | null;
  stored_answers: number; uncited_with_lookups: number; not_found: number; refused: number;
  /** Fix 25: questions outside Trinity's scope, and answers stopped by the instructions tripwire. */
  declined: number; tripwire: number;
  flags: string[];
};

export function summariseQuality(input: QualityInput): OrgQuality[] {
  const by = new Map<string, OrgQuality>();
  const org = (id: string) => {
    let q = by.get(id);
    if (!q) by.set(id, q = { org_id: id, answers: 0, inspection_runs: 0, models: {}, thumbs_up: 0, thumbs_down: 0, thumbs_down_rate: null, stored_answers: 0, uncited_with_lookups: 0, not_found: 0, refused: 0, declined: 0, tripwire: 0, flags: [] });
    return q;
  };
  for (const u of input.usage) {
    const q = org(u.org_id);
    if (u.kind === "chat") { q.answers++; if (u.model) q.models[u.model] = (q.models[u.model] ?? 0) + 1; }
    else if (u.kind === "inspection") q.inspection_runs++;
  }
  for (const f of input.feedback) {
    const q = org(f.org_id);
    if (f.rating === "down") q.thumbs_down++; else if (f.rating === "up") q.thumbs_up++;
  }
  for (const c of input.chats) {
    const q = org(c.org_id);
    for (const m of Array.isArray(c.messages) ? (c.messages as Record<string, unknown>[]) : []) {
      if (m.role !== "ai" || typeof m.text !== "string" || GREETING.test(m.text)) continue;
      q.stored_answers++;
      const lookups = Array.isArray(m.lookups) ? m.lookups.length : 0;
      const sources = Array.isArray(m.sources) ? m.sources.length : 0;
      if (m.guard === "tripwire") q.tripwire++;
      else if (m.guard === "declined") q.declined++;
      else if (m.text === REFUSAL) q.refused++;
      else if (NOT_FOUND.test(m.text)) q.not_found++;
      else if (lookups > 0 && sources === 0) q.uncited_with_lookups++;
    }
  }
  for (const q of by.values()) {
    q.thumbs_down_rate = q.answers ? Math.round((q.thumbs_down / q.answers) * 1000) / 1000 : null;
    if (q.tripwire) q.flags.push(`Instructions tripwire fired ${q.tripwire} time(s): review the questions in trinity_guard_events`);
    if (q.thumbs_down_rate !== null && q.thumbs_down_rate > TRIGGERS.thumbsDownRate) q.flags.push(`Thumbs-down rate above ${TRIGGERS.thumbsDownRate * 100} %: investigate (SOP-004)`);
  }
  return [...by.values()].sort((a, b) => b.answers - a.answers);
}
