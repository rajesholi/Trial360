// Part 62c: safety (AE / SAE) lists and the SAE 24-hour clock, shared by the Site360 pages and the API. The database
// checks the same lists (site360_ae_save in 20270127000001_part62c_safety_followup.sql); change both together.
export const AE_SEVERITIES = ['Mild', 'Moderate', 'Severe', 'Life-threatening', 'Fatal'] as const;
export const AE_RELATEDNESS = ['Unrelated', 'Unlikely', 'Possible', 'Probable', 'Definite'] as const;
export const AE_OUTCOMES = ['Recovered', 'Recovering', 'Not recovered', 'Recovered with sequelae', 'Fatal', 'Unknown'] as const;
/** ICH E2A seriousness criteria. */
export const SAE_CATEGORIES = ['Death', 'Life-threatening', 'Hospitalisation', 'Disability', 'Congenital anomaly', 'Important medical event'] as const;
export const NOTIFY_METHODS = ['Email', 'Phone', 'Fax', 'EDC or safety portal', 'Other'] as const;

/** An event that counts (voided ones were entered in error). Closed and the older "Resolved" are both finished. */
export const countsAsAe = (status?: string | null) => status !== 'Voided';
export const isOpenAe = (status?: string | null) => (status ?? 'Open') === 'Open';

export type SaeClockInput = { is_serious?: boolean | null; status?: string | null; sponsor_due_at?: string | null; sponsor_notified_at?: string | null };
export type SaeClock =
  | { state: 'none' }
  | { state: 'due'; due: string; msLeft: number; soon: boolean }
  | { state: 'late'; due: string; msLate: number }
  | { state: 'notified'; due: string | null; at: string; late: boolean };

/** Where an SAE stands against "report to the sponsor within 24 hours of awareness". `soon` = under 6 hours left. */
export function saeClock(a: SaeClockInput, now: number = Date.now()): SaeClock {
  if (!a.is_serious || a.status === 'Voided') return { state: 'none' };
  if (a.sponsor_notified_at) {
    const late = !!a.sponsor_due_at && new Date(a.sponsor_notified_at).getTime() > new Date(a.sponsor_due_at).getTime();
    return { state: 'notified', due: a.sponsor_due_at ?? null, at: a.sponsor_notified_at, late };
  }
  if (!a.sponsor_due_at) return { state: 'none' };
  const left = new Date(a.sponsor_due_at).getTime() - now;
  return left >= 0 ? { state: 'due', due: a.sponsor_due_at, msLeft: left, soon: left < 6 * 3600_000 } : { state: 'late', due: a.sponsor_due_at, msLate: -left };
}

/** "5 h 20 min", "45 min", "2 d 3 h". */
export function spanText(ms: number): string {
  const min = Math.max(0, Math.floor(ms / 60_000));
  const d = Math.floor(min / 1440), h = Math.floor((min % 1440) / 60), m = min % 60;
  if (d > 0) return `${d} d ${h} h`;
  if (h > 0) return `${h} h ${m} min`;
  return `${m} min`;
}
