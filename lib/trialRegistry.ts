// TrialFinder condition pages: live numbers from the ClinicalTrials.gov v2 API (public, no key).
// Requests are cached for a day by Next.js, matching the pages' revalidate time.

const API = "https://clinicaltrials.gov/api/v2/studies";
const DAY = 86400;
/** Studies read per condition for the phase and location counts; the "recruiting now" total is always exact. */
export const SAMPLE_MAX = 3000;

type Loc = { city?: string; state?: string; country?: string };
type RawStudy = {
  protocolSection?: {
    identificationModule?: { nctId?: string; briefTitle?: string };
    statusModule?: { lastUpdatePostDateStruct?: { date?: string } };
    sponsorCollaboratorsModule?: { leadSponsor?: { name?: string } };
    designModule?: { studyType?: string; phases?: string[] };
    eligibilityModule?: { healthyVolunteers?: boolean; minimumAge?: string; maximumAge?: string };
    contactsLocationsModule?: { locations?: Loc[] };
  };
};
type Page = { studies?: RawStudy[]; nextPageToken?: string; totalCount?: number };

export type Count = { name: string; count: number };
export type ConditionStats = {
  total: number;
  sampled: number;
  phases: Count[];
  usStudies: number;
  healthyVolunteers: number;
  usStates: Count[];
  countries: Count[];
};
export type RecentStudy = {
  nctId: string; title: string; phase: string; sponsor: string; ages: string; places: string; placeCount: number; updated: string;
};

async function fetchPage(params: Record<string, string>): Promise<Page> {
  const res = await fetch(`${API}?${new URLSearchParams({ ...params, format: "json" })}`, { next: { revalidate: DAY } });
  if (!res.ok) throw new Error(`ClinicalTrials.gov returned ${res.status}`);
  return res.json();
}

const PHASE_NAMES: Record<string, string> = {
  EARLY_PHASE1: "Early phase 1", PHASE1: "Phase 1", PHASE2: "Phase 2", PHASE3: "Phase 3", PHASE4: "Phase 4",
};

function phaseOf(s: RawStudy): string {
  const d = s.protocolSection?.designModule;
  if (d?.studyType === "OBSERVATIONAL") return "Observational";
  const real = (d?.phases ?? []).filter((p) => p !== "NA");
  // Trials of devices, programs and other non-drug treatments have no phase ("NA" in the registry).
  return real.length ? real.map((p) => PHASE_NAMES[p] ?? p).join(" / ") : NO_PHASE;
}
const NO_PHASE = "No phase (devices, programs)";

function top(map: Map<string, number>, n: number): Count[] {
  return [...map.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, n);
}

/** Recruiting studies for a search term: exact total, and phase and location counts from up to SAMPLE_MAX of them. */
export async function conditionStats(term: string): Promise<ConditionStats> {
  const base = { "query.term": term, "filter.overallStatus": "RECRUITING", fields: "NCTId,Phase,StudyType,LocationState,LocationCountry,HealthyVolunteers", pageSize: "1000", countTotal: "true" };
  const studies: RawStudy[] = [];
  let total = 0;
  let token: string | undefined;
  do {
    const page = await fetchPage(token ? { ...base, pageToken: token } : base);
    if (!total && typeof page.totalCount === "number") total = page.totalCount;
    studies.push(...(page.studies ?? []));
    token = page.nextPageToken;
  } while (token && studies.length < SAMPLE_MAX);

  const phaseCounts = new Map<string, number>();
  const states = new Map<string, number>();
  const countries = new Map<string, number>();
  let usStudies = 0;
  let healthyVolunteers = 0;
  for (const s of studies) {
    const phase = phaseOf(s);
    phaseCounts.set(phase, (phaseCounts.get(phase) ?? 0) + 1);
    if (s.protocolSection?.eligibilityModule?.healthyVolunteers) healthyVolunteers++;
    // Each study counts once per state and once per country, however many sites it has there.
    const locs = s.protocolSection?.contactsLocationsModule?.locations ?? [];
    const studyStates = new Set(locs.filter((l) => l.country === "United States" && l.state).map((l) => l.state as string));
    const studyCountries = new Set(locs.map((l) => l.country).filter((c): c is string => !!c));
    if (studyCountries.has("United States")) usStudies++;
    studyStates.forEach((st) => states.set(st, (states.get(st) ?? 0) + 1));
    studyCountries.forEach((c) => { if (c !== "United States") countries.set(c, (countries.get(c) ?? 0) + 1); });
  }
  const order = ["Early phase 1", "Phase 1", "Phase 1 / Phase 2", "Phase 2", "Phase 2 / Phase 3", "Phase 3", "Phase 4", NO_PHASE, "Observational"];
  const phases = [...phaseCounts.entries()].map(([name, count]) => ({ name, count }))
    .sort((a, b) => (order.indexOf(a.name) + 1 || 99) - (order.indexOf(b.name) + 1 || 99));
  return { total: total || studies.length, sampled: studies.length, phases, usStudies, healthyVolunteers, usStates: top(states, 12), countries: top(countries, 8) };
}

/** The most recently updated recruiting studies for a search term. */
export async function recentStudies(term: string, n = 8): Promise<RecentStudy[]> {
  const page = await fetchPage({
    "query.term": term, "filter.overallStatus": "RECRUITING", sort: "LastUpdatePostDate:desc", pageSize: String(n),
    fields: "NCTId,BriefTitle,Phase,StudyType,LocationCity,LocationState,LocationCountry,MinimumAge,MaximumAge,LeadSponsorName,LastUpdatePostDate",
  });
  return (page.studies ?? []).map((s) => {
    const p = s.protocolSection ?? {};
    const locs = p.contactsLocationsModule?.locations ?? [];
    const cities = [...new Set(locs.map((l) => [l.city, l.state || l.country].filter(Boolean).join(", ")).filter(Boolean))];
    const min = p.eligibilityModule?.minimumAge, max = p.eligibilityModule?.maximumAge;
    return {
      nctId: p.identificationModule?.nctId ?? "",
      title: p.identificationModule?.briefTitle ?? "",
      phase: phaseOf(s),
      sponsor: p.sponsorCollaboratorsModule?.leadSponsor?.name ?? "",
      ages: min && max ? `${min} – ${max}` : min ? `${min} and over` : max ? `Up to ${max}` : "Any age",
      places: cities.slice(0, 2).join(" · "),
      placeCount: cities.length,
      updated: p.statusModule?.lastUpdatePostDateStruct?.date ?? "",
    };
  }).filter((s) => s.nctId);
}
