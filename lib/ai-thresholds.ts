// Fix 6 (docs/fix6-plan.md): how an AI record-type result is shown. Shared by the server (lib/api/ai.ts, filing
// routes) and Document Intake, so the page and the server apply the same cut-offs. Owner decision 2026-10-26;
// to be revisited with the DD-071 accuracy results.

/** Below this, a record type is not suggested; it is kept as a hidden guess. */
export const CLASSIFY_MIN_SHOWN = 20;
/** At or above this, the top record type fills in the TMF artifact box (the person can change it). */
export const CLASSIFY_PREFILL = 70;
/** Shortest reason accepted when filing against an AI warning. */
export const OVERRIDE_REASON_MIN = 10;

/**
 * Fix 1: how the AI reads a file for classification. Office files other than .docx need the document converter
 * (checked on the server); "none" means no suggestion for that type.
 */
export type ReadMode = "pdf" | "image" | "text" | "office" | "none";
export function readMode(name: string | null, type: string | null): ReadMode {
  const n = (name ?? "").toLowerCase();
  if (/pdf/i.test(type ?? "") || n.endsWith(".pdf")) return "pdf";
  if (/\.(png|jpe?g)$/.test(n)) return "image";
  if (/\.(docx|txt|csv|md)$/.test(n) || /^text\//i.test(type ?? "")) return "text";
  if (/\.(doc|xlsx?|pptx?)$/.test(n)) return "office";
  return "none";
}
export const NOT_AVAILABLE = "AI suggestions aren't available for this file type yet.";

export type ClassifyOutcome ="prefill" | "suggest" | "no_clear_match" | "not_trial_record";
type Scored = { artifact_num: string; confidence: number };

/** Splits the AI's record types (best first, confidence 0-100) into what is shown and the hidden guesses. */
export function sortClassification<S extends Scored>(isTrialRecord: boolean, all: S[]): { outcome: ClassifyOutcome; suggestions: S[]; low_confidence_guesses: S[] } {
  if (!isTrialRecord) return { outcome: "not_trial_record", suggestions: [], low_confidence_guesses: all.slice(0, 3) };
  const suggestions = all.filter((s) => s.confidence >= CLASSIFY_MIN_SHOWN).slice(0, 3);
  const low_confidence_guesses = all.filter((s) => s.confidence < CLASSIFY_MIN_SHOWN).slice(0, 3);
  if (!suggestions.length) return { outcome: "no_clear_match", suggestions, low_confidence_guesses };
  return { outcome: suggestions[0].confidence >= CLASSIFY_PREFILL ? "prefill" : "suggest", suggestions, low_confidence_guesses };
}

type StoredOutput = { outcome?: ClassifyOutcome; is_trial_record?: boolean; low_confidence_guesses?: Scored[] } | null | undefined;

/** The outcome of a stored classification (classify-v2 rows have no outcome field). */
export function outcomeOf(output: StoredOutput): ClassifyOutcome {
  return output?.outcome ?? (output?.is_trial_record === false ? "not_trial_record" : "suggest");
}

/** Filing needs a reason when the AI said "not a trial record", or the artifact is one of its hidden weak guesses. */
export function overrideReasonNeeded(output: StoredOutput, artifactNum: string | null): boolean {
  const o = outcomeOf(output);
  if (o === "not_trial_record") return true;
  return o === "no_clear_match" && !!artifactNum && (output?.low_confidence_guesses ?? []).some((g) => g.artifact_num === artifactNum);
}
