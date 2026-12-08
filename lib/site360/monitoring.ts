// Part 62b: monitoring visit lists shared by the Site360 page and the API. The database checks the same lists
// (site360_mv_save in 20270128000001_part62b_monitoring_visits.sql); change both together.
export const MONITORING_VISIT_TYPES = ['Site initiation', 'Interim monitoring', 'Remote monitoring', 'Close-out'] as const;
export const MONITORING_STATUSES = ['Scheduled', 'Confirmed', 'Completed', 'Report Finalized', 'Cancelled'] as const;

/** Done: the visit took place (the dashboard counts these). */
export const isVisitDone = (status?: string | null) => status === 'Completed' || status === 'Report Finalized';
/** Still ahead: not done and not cancelled. */
export const isVisitAhead = (status?: string | null) => status === 'Scheduled' || status === 'Confirmed';
/** An open action item past its due date (dates are YYYY-MM-DD; today is the browser's or the server's date). */
export const isItemOverdue = (item: { status?: string | null; due_date?: string | null }, today: string) =>
  item.status === 'Open' && !!item.due_date && item.due_date < today;
