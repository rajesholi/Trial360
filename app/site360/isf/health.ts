// ISF health (docs/isf/plan.md Phase 3): placeholder states, expiry, timeliness (ISF Plan 9: filed within 5 business
// days of receipt), per-zone issues and score, and the protocol amendment checklist. Pure functions over the data the
// page already loads (RLS applies); no React, so they are unit-tested directly.
import type { IndexData, IsfRecord, Item, Zone } from './types';

export const TIMELY_BUSINESS_DAYS = 5;
export const REVIEW_OVERDUE_DAYS = 7;
export const DRAFT_STALE_DAYS = 14;
export const EXPIRY_SOON_DAYS = 30;
export const EXPIRY_WARN_DAYS = 60;

// ---------------------------------------------------------------------------------------------------------------
// Dates. All dates are YYYY-MM-DD; timestamps are reduced to the user's local day by the caller (toLocalDay).
// ---------------------------------------------------------------------------------------------------------------
const dayMs = 86_400_000;
const utc = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
/** Whole days from a to b (b later = positive). */
export const daysBetween = (a: string, b: string) => Math.round((utc(b) - utc(a)) / dayMs);
/** The local calendar day of a timestamp. */
export const toLocalDay = (ts: string) => { const d = new Date(ts); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10); };

/** Business days (Mon-Fri) after `from` up to and including `to`. Same day = 0. Public holidays are not known. */
export function businessDays(from: string, to: string): number {
  if (to <= from) return 0;
  let n = 0;
  for (let t = utc(from) + dayMs; t <= utc(to); t += dayMs) {
    const wd = new Date(t).getUTCDay();
    if (wd !== 0 && wd !== 6) n++;
  }
  return n;
}

// ---------------------------------------------------------------------------------------------------------------
// Placeholders and records
// ---------------------------------------------------------------------------------------------------------------
export const liveRecords = (records: IsfRecord[], itemId: string) => records.filter((r) => r.index_item_id === itemId && r.status !== 'Archived');

export type PlaceholderKind = 'na' | 'sponsor' | 'expected' | 'partial' | 'filed';
export function placeholderState(item: Item, records: IsfRecord[]): { kind: PlaceholderKind; label: string; done: boolean; filed: number } {
  if (item.applicability === 'Not Applicable') return { kind: 'na', label: 'Not Applicable', done: true, filed: 0 };
  if (item.applicability === 'Provided by Sponsor') return { kind: 'sponsor', label: 'Provided by Sponsor', done: true, filed: 0 };
  const n = liveRecords(records, item.id).length;
  if (n === 0) return { kind: 'expected', label: 'Expected', done: false, filed: 0 };
  if (n < item.expected_count) return { kind: 'partial', label: `${n} of ${item.expected_count} filed`, done: false, filed: n };
  return { kind: 'filed', label: item.expected_count > 1 ? `${n} of ${item.expected_count} filed` : 'Filed', done: true, filed: n };
}

export type ExpiryLevel = 'expired' | 'soon' | 'warn' | null;
/** expired: before today; soon: within 30 days; warn: within 60 days. Archived records are ignored. */
export function expiryLevel(r: IsfRecord, today: string): ExpiryLevel {
  if (!r.expiry_date || r.status === 'Archived') return null;
  const d = daysBetween(today, r.expiry_date);
  return d < 0 ? 'expired' : d <= EXPIRY_SOON_DAYS ? 'soon' : d <= EXPIRY_WARN_DAYS ? 'warn' : null;
}

// ---------------------------------------------------------------------------------------------------------------
// Timeliness (ISF Plan 9): received -> filed (record created) within 5 business days.
// ---------------------------------------------------------------------------------------------------------------
export type Timeliness = { measured: number; onTime: number; late: number; notMeasured: number; pct: number | null };
export type TimelinessReport = Timeliness & { byPerson: { who: string; t: Timeliness }[]; byZone: { zone: string; t: Timeliness }[]; lateRecords: { record: IsfRecord; days: number }[] };

const empty = (): Timeliness => ({ measured: 0, onTime: 0, late: 0, notMeasured: 0, pct: null });
const add = (t: Timeliness, late: boolean | null) => {
  if (late === null) t.notMeasured++;
  else { t.measured++; if (late) t.late++; else t.onTime++; }
  t.pct = t.measured ? Math.round((100 * t.onTime) / t.measured) : null;
};

export function filingDelay(r: IsfRecord): number | null {
  return r.received_date ? businessDays(r.received_date, toLocalDay(r.created_at)) : null;
}

export function timeliness(records: IsfRecord[]): TimelinessReport {
  const all = empty();
  const people = new Map<string, Timeliness>();
  const zones = new Map<string, Timeliness>();
  const lateRecords: { record: IsfRecord; days: number }[] = [];
  for (const r of records) {
    if (r.status === 'Archived') continue;
    const d = filingDelay(r);
    const late = d === null ? null : d > TIMELY_BUSINESS_DAYS;
    add(all, late);
    const who = r.uploaded_by_email ?? 'unknown';
    if (!people.has(who)) people.set(who, empty());
    add(people.get(who)!, late);
    const z = r.zone ?? 'none';
    if (!zones.has(z)) zones.set(z, empty());
    add(zones.get(z)!, late);
    if (late) lateRecords.push({ record: r, days: d! });
  }
  return {
    ...all,
    byPerson: [...people].map(([who, t]) => ({ who, t })).sort((a, b) => a.who.localeCompare(b.who)),
    byZone: [...zones].map(([zone, t]) => ({ zone, t })).sort((a, b) => a.zone.localeCompare(b.zone)),
    lateRecords: lateRecords.sort((a, b) => b.days - a.days),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Issues and score per zone
// ---------------------------------------------------------------------------------------------------------------
export type IssueKind = 'missing_core' | 'short_count' | 'expired' | 'expiring_soon' | 'expiring' | 'review_overdue' | 'draft_stale' | 'na_pending' | 'reassess' | 'late_filing' | 'not_in_index';
export type Issue = { kind: IssueKind; severity: 'high' | 'medium' | 'low'; label: string; items: Item[]; records: IsfRecord[] };

/** Points taken off the zone's Core completeness for each problem. Shown on the Dashboard as "How the score is worked out". */
export const PENALTY: Partial<Record<IssueKind, number>> = { expired: 10, short_count: 3, review_overdue: 3, reassess: 3, expiring_soon: 2 };

export const ISSUE_TEXT: Record<IssueKind, { severity: Issue['severity']; label: (n: number) => string }> = {
  missing_core: { severity: 'high', label: (n) => `${n} Core placeholder${n === 1 ? '' : 's'} with nothing filed` },
  expired: { severity: 'high', label: (n) => `${n} record${n === 1 ? '' : 's'} expired` },
  short_count: { severity: 'medium', label: (n) => `${n} placeholder${n === 1 ? '' : 's'} with fewer records than expected` },
  expiring_soon: { severity: 'medium', label: (n) => `${n} record${n === 1 ? '' : 's'} expiring within ${EXPIRY_SOON_DAYS} days` },
  review_overdue: { severity: 'medium', label: (n) => `${n} record${n === 1 ? '' : 's'} waiting more than ${REVIEW_OVERDUE_DAYS} days for review` },
  reassess: { severity: 'medium', label: (n) => `${n} Not Applicable item${n === 1 ? '' : 's'} to reassess` },
  expiring: { severity: 'low', label: (n) => `${n} record${n === 1 ? '' : 's'} expiring within ${EXPIRY_WARN_DAYS} days` },
  draft_stale: { severity: 'low', label: (n) => `${n} draft${n === 1 ? '' : 's'} older than ${DRAFT_STALE_DAYS} days` },
  na_pending: { severity: 'low', label: (n) => `${n} Not Applicable proposal${n === 1 ? '' : 's'} waiting for approval` },
  late_filing: { severity: 'low', label: (n) => `${n} record${n === 1 ? '' : 's'} filed more than ${TIMELY_BUSINESS_DAYS} business days after receipt` },
  not_in_index: { severity: 'medium', label: (n) => `${n} record${n === 1 ? '' : 's'} not placed in the ISF Index` },
};

export type ZoneHealth = { code: string; name: string; coreApplicable: number; coreDone: number; completeness: number; score: number; issues: Issue[] };

function issuesFor(items: Item[], records: IsfRecord[], today: string): Issue[] {
  const ids = new Set(items.map((i) => i.id));
  const recs = records.filter((r) => r.index_item_id && ids.has(r.index_item_id) && r.status !== 'Archived');
  const found: Record<IssueKind, { items: Item[]; records: IsfRecord[] }> = Object.fromEntries(
    (Object.keys(ISSUE_TEXT) as IssueKind[]).map((k) => [k, { items: [], records: [] }])) as never;
  for (const i of items) {
    const s = placeholderState(i, records);
    if (s.kind === 'expected' && i.inclusion === 'Core') found.missing_core.items.push(i);
    if (s.kind === 'partial') found.short_count.items.push(i);
    if (i.applicability === 'Applicable' && i.na_proposed_by) found.na_pending.items.push(i);
    if (i.reassess_due) found.reassess.items.push(i);
  }
  for (const r of recs) {
    const e = expiryLevel(r, today);
    if (e === 'expired') found.expired.records.push(r);
    else if (e === 'soon') found.expiring_soon.records.push(r);
    else if (e === 'warn') found.expiring.records.push(r);
    if (r.status === 'Under Review' && r.submitted_at && daysBetween(toLocalDay(r.submitted_at), today) > REVIEW_OVERDUE_DAYS) found.review_overdue.records.push(r);
    if (r.status === 'Draft' && daysBetween(toLocalDay(r.created_at), today) > DRAFT_STALE_DAYS) found.draft_stale.records.push(r);
    const d = filingDelay(r);
    if (d !== null && d > TIMELY_BUSINESS_DAYS) found.late_filing.records.push(r);
  }
  return (Object.keys(found) as IssueKind[])
    .map((k) => ({ kind: k, ...found[k], n: found[k].items.length + found[k].records.length }))
    .filter((x) => x.n > 0)
    .map(({ kind, items: it, records: rs, n }) => ({ kind, severity: ISSUE_TEXT[kind].severity, label: ISSUE_TEXT[kind].label(n), items: it, records: rs }))
    .sort((a, b) => ['high', 'medium', 'low'].indexOf(a.severity) - ['high', 'medium', 'low'].indexOf(b.severity));
}

/** Score = Core completeness % minus PENALTY points per problem, floored at 0. A zone with no applicable Core starts at 100. */
export function zoneHealth(zone: Zone, records: IsfRecord[], today: string): ZoneHealth {
  const items = zone.sections.flatMap((s) => s.artifacts.flatMap((a) => a.items));
  const core = items.filter((i) => i.inclusion === 'Core' && i.applicability === 'Applicable');
  const coreDone = core.filter((i) => placeholderState(i, records).done).length;
  const completeness = core.length ? Math.round((100 * coreDone) / core.length) : 100;
  const issues = issuesFor(items, records, today);
  const penalty = issues.reduce((sum, i) => sum + (PENALTY[i.kind] ?? 0) * (i.items.length + i.records.length), 0);
  return { code: zone.code, name: zone.name, coreApplicable: core.length, coreDone, completeness, score: Math.max(0, completeness - penalty), issues };
}

export function isfHealth(data: IndexData, records: IsfRecord[], today: string) {
  const zones = (data.zones ?? []).map((z) => zoneHealth(z, records, today));
  const coreApplicable = zones.reduce((s, z) => s + z.coreApplicable, 0);
  const coreDone = zones.reduce((s, z) => s + z.coreDone, 0);
  const completeness = coreApplicable ? Math.round((100 * coreDone) / coreApplicable) : 100;
  const notInIndex = records.filter((r) => !r.index_item_id && r.status !== 'Archived');
  // Overall score: zones weighted by their applicable Core placeholders.
  const score = coreApplicable ? Math.round(zones.reduce((s, z) => s + z.score * z.coreApplicable, 0) / coreApplicable) : 100;
  const extra: Issue[] = notInIndex.length ? [{ kind: 'not_in_index', severity: 'medium', label: ISSUE_TEXT.not_in_index.label(notInIndex.length), items: [], records: notInIndex }] : [];
  return { zones, coreApplicable, coreDone, completeness, score, extra };
}

// ---------------------------------------------------------------------------------------------------------------
// Protocol amendment checklist: what usually follows a filed amendment (ISF RM placeholders), and whether a record
// was filed there on or after the amendment.
// ---------------------------------------------------------------------------------------------------------------
export const AMENDMENT_SUBARTIFACT = 'ISF_02.04.02-01';
export type FollowUp = { key: string; label: string; hint: string; subartifact?: string; artifacts?: string[]; optional?: boolean };
export const AMENDMENT_FOLLOW_UPS: FollowUp[] = [
  { key: 'summary', label: 'Summary of changes filed', hint: 'ISF_02.04.02 Protocol Summary of Changes', subartifact: 'ISF_02.04.02-02' },
  { key: 'irb_submission', label: 'Submitted to the IRB / IEC', hint: 'ISF_05.03.01 IRB or IEC Submission', artifacts: ['ISF_05.03.01'] },
  { key: 'irb_decision', label: 'IRB / IEC decision filed', hint: 'ISF_05.02.01 IRB or IEC Decision', artifacts: ['ISF_05.02.01'] },
  { key: 'signature_page', label: 'Amendment signature page signed by the PI', hint: 'ISF_07.03.11 Protocol Amendment Signature Page', artifacts: ['ISF_07.03.11'] },
  { key: 'training', label: 'Site staff trained on the amendment', hint: 'ISF_07.07.01 Site Evidence of Training or ISF_02.05.01 meeting/training material', artifacts: ['ISF_07.07.01', 'ISF_02.05.01'] },
  { key: 'consent', label: 'Revised consent form filed (if the consent changed)', hint: 'ISF_03.03.01 Blank ICF', artifacts: ['ISF_03.03.01'], optional: true },
];

const recordDay = (r: IsfRecord) => r.received_date ?? toLocalDay(r.created_at);

export type AmendmentCheck = { amendment: IsfRecord; steps: { step: FollowUp; done: IsfRecord | null }[]; reassessed: boolean; open: number };

/** reassessmentDays: local days on which a Not Applicable reassessment was started (from the ISF audit trail). */
export function amendmentChecklist(records: IsfRecord[], reassessmentDays: string[]): AmendmentCheck[] {
  const live = records.filter((r) => r.status !== 'Archived');
  return live.filter((r) => r.subartifact_code === AMENDMENT_SUBARTIFACT)
    .sort((a, b) => (recordDay(a) < recordDay(b) ? 1 : -1))
    .map((amendment) => {
      const since = recordDay(amendment);
      const steps = AMENDMENT_FOLLOW_UPS.map((step) => ({
        step,
        done: live.find((r) => r.id !== amendment.id && recordDay(r) >= since
          && ((step.subartifact && r.subartifact_code === step.subartifact) || (step.artifacts && !!r.artifact_num && step.artifacts.includes(r.artifact_num)))) ?? null,
      }));
      const reassessed = reassessmentDays.some((d) => d >= since);
      return { amendment, steps, reassessed, open: steps.filter((s) => !s.done && !s.step.optional).length + (reassessed ? 0 : 1) };
    });
}
