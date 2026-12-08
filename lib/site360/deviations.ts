// Part 69a: protocol deviation lists shared by the Site360 page and the API. The database checks the same lists
// (site360_deviation_save in 20270125000001_part69a_protocol_deviations.sql); change both together.
export const DEVIATION_CATEGORIES = [
  'Missed visit', 'Out-of-window visit', 'Missed assessment', 'Informed consent', 'Eligibility',
  'Investigational product', 'Missed diary entry', 'Other',
] as const;
export type DeviationCategory = (typeof DEVIATION_CATEGORIES)[number];

export const DEVIATION_SEVERITIES = ['Major', 'Minor'] as const;
export type DeviationSeverity = (typeof DEVIATION_SEVERITIES)[number];

/** Suggested and Dismissed come from Participant360 (Part 49); the rest are set on the Protocol deviations page. */
export const DEVIATION_STATUSES = ['Suggested', 'Dismissed', 'Open', 'Under review', 'Closed', 'Voided'] as const;
export type DeviationStatus = (typeof DEVIATION_STATUSES)[number];

/** A deviation that counts for the site (not a suggestion waiting for review, not dismissed or voided). */
export const countsAsDeviation = (status?: string | null) => ['Open', 'Under review', 'Closed'].includes(status ?? '');
/** Still needs work. */
export const isOpenDeviation = (status?: string | null) => status === 'Open' || status === 'Under review';
