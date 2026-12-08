// Part 64a: the Site360 delegation log. The fixed task list (the database checks the same codes) and the plain-words
// status and warnings shown for each delegation. Used by the API, the page and the tests.

export const DELEGATION_TASKS = [
  { code: "consent", label: "Informed consent" },
  { code: "eligibility", label: "Eligibility assessment" },
  { code: "medical_history", label: "Medical history" },
  { code: "physical_exam", label: "Physical examination" },
  { code: "vitals", label: "Vital signs" },
  { code: "ecg", label: "ECG" },
  { code: "sample_collection", label: "Sample collection" },
  { code: "sample_processing", label: "Sample processing and shipping" },
  { code: "ip_dispensing", label: "Dispense study drug" },
  { code: "ip_accountability", label: "Study drug accountability" },
  { code: "ae_assessment", label: "Adverse event assessment" },
  { code: "crf_entry", label: "Data entry (CRF)" },
  { code: "questionnaires", label: "Participant questionnaires" },
  { code: "scheduling", label: "Visit scheduling" },
  { code: "other", label: "Other" },
] as const;

/** The meaning of the PI's signature: shown in the sign dialog and stored word for word on each signed delegation. */
export const DELEGATION_SIGNATURE_MEANING = "I delegate the listed tasks to the listed people and confirm they are qualified and trained to do them.";

export type DelegationTaskCode = (typeof DELEGATION_TASKS)[number]["code"];
export const DELEGATION_TASK_CODES = DELEGATION_TASKS.map((t) => t.code) as [DelegationTaskCode, ...DelegationTaskCode[]];
const LABELS: Record<string, string> = Object.fromEntries(DELEGATION_TASKS.map((t) => [t.code, t.label]));

export function taskLabels(codes: string[], other: string | null): string[] {
  return codes.map((c) => (c === "other" && other ? `Other: ${other}` : LABELS[c] ?? c));
}

export type DelegationRow = {
  id: string; staff_user_id: string; staff_name: string | null; staff_email: string | null; role: string | null;
  task_codes: string[]; other_task: string | null; effective_date: string; expiry_date: string | null;
  signed_at: string | null; signed_by_email: string | null; created_at: string; created_by_email: string | null;
  ended_at: string | null; ended_by_email: string | null; end_reason: string | null;
};

export type DelegationStatus = "Ended" | "Awaiting PI signature" | "Expired" | "Not started yet" | "Active";

/** Dates are YYYY-MM-DD; `today` is the site's date as YYYY-MM-DD. */
export function delegationStatus(d: Pick<DelegationRow, "ended_at" | "signed_at" | "effective_date" | "expiry_date">, today: string): DelegationStatus {
  if (d.ended_at) return "Ended";
  if (!d.signed_at) return "Awaiting PI signature";
  if (d.expiry_date && d.expiry_date < today) return "Expired";
  if (d.effective_date > today) return "Not started yet";
  return "Active";
}

export type DelegationFacts = {
  /** The person is still an active user of the site. */
  activeUser: boolean;
  /** The person is still on the study team. */
  onTeam: boolean;
  /** The person has at least one training record for this study that is in date and not revoked. */
  currentTraining: boolean;
};

/** Warnings for a delegation that has not ended. Plain words, shown on the page. */
export function delegationWarnings(d: Pick<DelegationRow, "ended_at" | "expiry_date">, facts: DelegationFacts, today: string): string[] {
  if (d.ended_at) return [];
  const w: string[] = [];
  if (!facts.activeUser) w.push("This person's account is no longer active. End the delegation.");
  else if (!facts.onTeam) w.push("This person is no longer on the study team. End the delegation.");
  if (!facts.currentTraining) w.push("No current training is recorded for this study.");
  if (d.expiry_date && d.expiry_date < today) w.push("The delegation has expired. End it, and add a new one if the person still does these tasks.");
  return w;
}
