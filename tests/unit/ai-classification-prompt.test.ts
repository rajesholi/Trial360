// SOP-009 / docs/validation/ai-accuracy-protocol.md: the classification prompt is versioned (classify-v3). Any change to
// its text must come with a new PROMPT_VERSION and a new accuracy study, so this test pins the exact text.
import { describe, expect, it } from "vitest";
import { PROMPT_VERSION, classificationCall, sortSuggestions } from "@/lib/api/ai";
import { CLASSIFY_MIN_SHOWN, CLASSIFY_PREFILL, outcomeOf, overrideReasonNeeded } from "@/lib/ai-thresholds";

const candidates = [
  { artifact_num: "02.01.02", artifact_name: "Protocol" },
  { artifact_num: "05.02.07", artifact_name: "Curriculum Vitae" },
];

describe("classification prompt (classify-v3)", () => {
  it("is the version the accuracy study measured", () => {
    expect(PROMPT_VERSION.classification).toBe("classify-v3");
    const call = classificationCall(new Uint8Array([1]), candidates);
    expect(call.maxTokens).toBe(4000);
    expect(call.instructions).toBe(
      "You assist a clinical trial master file (TMF) team. Use only what is in the attached document. " +
      "For every claim give the 1-based page number and a short verbatim quote as evidence. Confidence is 0-100. " +
      "You only suggest: a person makes every decision.\n\n" +
      "First decide whether the document is a clinical trial record: made for, by or about a clinical study, " +
      "its sites, participants, investigational product, oversight or conduct. Blank trial forms and templates count. Teaching " +
      "material, personal or commercial papers unrelated to a study do not. Set is_trial_record accordingly.\n\n" +
      "In overall_reason write one or two sentences, for the person filing it, on what the document is and how clearly it fits a " +
      "record type, without naming artifact numbers. Give evidence for it in overall_evidence.\n\n" +
      "Then list the closest record types, choosing ONLY from this list (artifact number and name):\n" +
      "02.01.02 Protocol\n05.02.07 Curriculum Vitae\n\n" +
      "Return up to 3 suggestions, best first. Confidence must honestly reflect the fit: a weak or forced match gets a low " +
      "confidence, and a document that is not a clinical trial record must never get a high one.");
  });
});

describe("what is shown (Fix 6: 20 % shown, 70 % prefill)", () => {
  const known = new Map(candidates.map((c) => [c.artifact_num, c]));
  const out = (is_trial_record: boolean, scores: [string, number][]) => sortSuggestions({ is_trial_record, overall_reason: "r", overall_evidence: [],
    suggestions: scores.map(([artifact_num, confidence]) => ({ artifact_num, confidence, reason: "x", evidence: [] })) }, known);
  const nums = (l: { artifact_num: string; confidence: number }[]) => l.map((s) => [s.artifact_num, s.confidence]);

  it("uses the agreed cut-offs", () => {
    expect([CLASSIFY_MIN_SHOWN, CLASSIFY_PREFILL]).toEqual([20, 70]);
  });

  it("keeps only the study's record types, with confidence clamped to 0-100", () => {
    const r = out(true, [["99.99.99", 99], ["02.01.02", 140.4], ["05.02.07", -3]]);
    expect(nums(r.suggestions)).toEqual([["02.01.02", 100]]);
    expect(nums(r.low_confidence_guesses)).toEqual([["05.02.07", 0]]);
  });

  it("prefills at 70 % and over, suggests from 20 to 69 %", () => {
    expect(out(true, [["02.01.02", 70], ["05.02.07", 30]]).outcome).toBe("prefill");
    expect(out(true, [["02.01.02", 69.4], ["05.02.07", 20]]).outcome).toBe("suggest");
    expect(nums(out(true, [["02.01.02", 69.4], ["05.02.07", 20]]).suggestions)).toEqual([["02.01.02", 69], ["05.02.07", 20]]);
  });

  it("under 20 % nothing is suggested; the guesses are kept hidden", () => {
    const r = out(true, [["02.01.02", 19.4], ["05.02.07", 5]]);
    expect(r.outcome).toBe("no_clear_match");
    expect(r.suggestions).toEqual([]);
    expect(nums(r.low_confidence_guesses)).toEqual([["02.01.02", 19], ["05.02.07", 5]]);
  });

  it("a document that is not a trial record is never suggested, whatever its score", () => {
    const r = out(false, [["02.01.02", 90]]);
    expect(r.outcome).toBe("not_trial_record");
    expect(r.suggestions).toEqual([]);
    expect(nums(r.low_confidence_guesses)).toEqual([["02.01.02", 90]]);
  });
});

describe("filing against an AI warning needs a reason", () => {
  const guesses = [{ artifact_num: "05.02.07", confidence: 8 }];
  it("always after 'not a trial record'", () => {
    expect(overrideReasonNeeded({ outcome: "not_trial_record", low_confidence_guesses: guesses }, "02.01.02")).toBe(true);
  });
  it("after 'no clear match' only when a hidden guess is filed", () => {
    expect(overrideReasonNeeded({ outcome: "no_clear_match", low_confidence_guesses: guesses }, "05.02.07")).toBe(true);
    expect(overrideReasonNeeded({ outcome: "no_clear_match", low_confidence_guesses: guesses }, "02.01.02")).toBe(false);
  });
  it("never for a shown suggestion, or without an AI result", () => {
    expect(overrideReasonNeeded({ outcome: "suggest", low_confidence_guesses: guesses }, "05.02.07")).toBe(false);
    expect(overrideReasonNeeded(null, "05.02.07")).toBe(false);
  });
  it("reads classify-v2 rows, which have no outcome field", () => {
    expect(outcomeOf({ is_trial_record: false })).toBe("not_trial_record");
    expect(outcomeOf({ is_trial_record: true })).toBe("suggest");
  });
});
