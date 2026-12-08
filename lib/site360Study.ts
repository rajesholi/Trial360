// Part 61 (docs/part61-plan.md): Site360 is study-first. The study a page works on comes from the address bar;
// localStorage only remembers the last study opened (for "Continue" and for old links without a study).

export const SITE360_STUDY_PHASES = ["Phase I", "Phase II", "Phase III", "Phase IV", "Observational"] as const;
export const SITE360_STUDY_STATUSES = ["Startup", "Active", "Closeout", "Completed"] as const;

// A person's role on one study (study_members.role). Their account role (user_roles) comes from SITE_ROLES.
export const SITE360_STUDY_ROLES = ["Site Coordinator", "PI", "Sub-Investigator", "CRC", "Pharmacist", "Regulatory Coordinator", "Read Only"] as const;

// Part 62a: movements in the IP accountability ledger (ip_transactions.txn_type).
export const IP_TXN_TYPES = ["Received", "Dispensed", "Returned", "Returned to sponsor", "Destroyed", "Correction"] as const;
export type IpTxnType = (typeof IP_TXN_TYPES)[number];

export const SITE360_LAST_STUDY_KEY = "site360_active_study";

/** The study workspace address for a panel, e.g. /site360/studies/<uuid>/participants. */
export function site360StudyHref(studyUuid: string, panel = "dashboard"): string {
  return `/site360/studies/${encodeURIComponent(studyUuid)}/${panel}`;
}

/** A standalone study page (ISF, Participant360 staff pages) opened for one study: /site360/isf?study=<uuid>. */
export function site360PageHref(path: string, studyUuid: string): string {
  return `${path}?study=${encodeURIComponent(studyUuid)}`;
}

export function rememberSite360Study(studyUuid: string): void {
  try { localStorage.setItem(SITE360_LAST_STUDY_KEY, studyUuid); } catch { /* storage unavailable */ }
}

export function lastSite360Study(): string | null {
  try { return localStorage.getItem(SITE360_LAST_STUDY_KEY); } catch { return null; }
}

/**
 * Where a standalone page's "Back" link goes: the study workspace it was opened from, else Site360 Studies.
 * Pass the page's study (possibly "" while loading) when used in render, so server and browser render the same link;
 * call it with no argument only in event handlers, where it falls back to the address bar and the last study.
 */
export function site360BackHref(studyUuid?: string | null): string {
  let id = studyUuid || null;
  if (studyUuid === undefined && typeof window !== "undefined") id = new URLSearchParams(window.location.search).get("study") || lastSite360Study();
  return id ? site360StudyHref(id) : "/site360";
}

export const SITE360_NO_STUDY_ACCESS = "That study does not exist or you do not have access to it.";

/**
 * The study a standalone page should show: ?study=<uuid> when present (it must be one of the site's studies,
 * otherwise null so the page can say so), else the last study opened, else the first study.
 */
export function pickSite360Study<T extends { id: string }>(list: T[]): { study: T | null; denied: boolean } {
  let wanted: string | null = null;
  if (typeof window !== "undefined") wanted = new URLSearchParams(window.location.search).get("study");
  if (wanted) {
    const s = list.find((x) => x.id === wanted) ?? null;
    if (s) rememberSite360Study(s.id);
    return { study: s, denied: !s };
  }
  const saved = lastSite360Study();
  return { study: list.find((x) => x.id === saved) ?? list[0] ?? null, denied: false };
}
