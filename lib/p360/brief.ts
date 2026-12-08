// Part 56 (D28, D29): AI pre-visit brief for site staff. The AI reads only what p360_brief_input returns (codes,
// coded answers, relative days) and writes a short list of lines, each citing the source ids it came from. Lines that
// cite nothing or an unknown source are dropped and counted. The AI never writes participant data.
import * as z from "zod/v4";
import type { ModelCall } from "@/lib/api/ai";

export const BRIEF_PROMPT_VERSION = "p360-brief-v1";

const BriefOut = z.object({
  lines: z.array(z.object({
    kind: z.enum(["summary", "change", "missed", "alert", "ask"]),
    text: z.string(),
    sources: z.array(z.string()),
  })),
});
export type BriefOutput = z.infer<typeof BriefOut>;
export type BriefLine = { kind: BriefOutput["lines"][number]["kind"]; text: string; sources: string[] };

/** Never in the input: checked by the route before any call (D29). */
export const FORBIDDEN_KEYS = ["full_name", "email", "phone", "date_of_birth", "dob", "address", "note", "site_note", "source_note"];

export function briefCall(input: unknown): ModelCall<BriefOutput> {
  return {
    text: JSON.stringify(input, null, 1),
    schema: BriefOut,
    maxTokens: 2000,
    instructions:
      "You help a clinical research coordinator prepare for a visit or call with one study participant. The attached JSON is " +
      "everything you may use: the participant code, their diary and questionnaire windows of the last 28 days (day is days from " +
      "today, negative is the past), coded answers, missed windows with the reason the site recorded, safety alerts, and the " +
      "site's risk reasons. Free-text answers are not included.\n\n" +
      "Write at most 8 short lines in plain English for the coordinator:\n" +
      "- kind 'summary': one line on how the participant is doing overall (completion, any pattern).\n" +
      "- kind 'change': answers that changed noticeably across windows (for example a score going up).\n" +
      "- kind 'missed': missed windows and the reasons recorded.\n" +
      "- kind 'alert': safety alerts and whether they are still open.\n" +
      "- kind 'ask': up to 2 neutral topics to check with the participant. Never suggest a diagnosis, a treatment or a change to " +
      "study medication, and never tell staff how to score or change an answer.\n\n" +
      "Every line must list in sources the ref ids (like W3 or A1) of the windows or alerts it is based on; a line without a real " +
      "source is not allowed. Use only facts in the JSON; if there is little data, say so in one summary line. Do not mention the " +
      "participant by anything other than their code.",
  };
}

/** Keeps lines that cite at least one known source (unknown ones are removed from the line); counts the rest. */
export function checkLines(output: BriefOutput, refs: Record<string, unknown>): { lines: BriefLine[]; dropped: number } {
  const lines: BriefLine[] = [];
  let dropped = 0;
  for (const l of output.lines.slice(0, 8)) {
    const sources = [...new Set(l.sources.map((s) => s.trim().toUpperCase()))].filter((s) => s in refs);
    const text = l.text.trim().slice(0, 400);
    if (!sources.length || !text) { dropped++; continue; }
    lines.push({ kind: l.kind, text, sources });
  }
  dropped += Math.max(0, output.lines.length - 8);
  return { lines, dropped };
}

/** True when any key anywhere in the value is one that must never reach the AI. */
export function hasForbiddenKey(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasForbiddenKey);
  if (value && typeof value === "object") {
    return Object.entries(value).some(([k, v]) => FORBIDDEN_KEYS.includes(k.toLowerCase()) || hasForbiddenKey(v));
  }
  return false;
}
