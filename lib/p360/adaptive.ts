// Part 60: the bridge between a questionnaire version (FHIR questions + adaptive parameters) and the CAT engine.
// Shared by the library route (check before saving), the answer route (replay and score) and the diary screen.
import { checkBank, type CatAnswers, type CatBank } from "./cat";
import { parseQuestionnaire, type Answers, type Item } from "./questionnaire";

/** The bank of an adaptive version: its choice questions, in order, with their parameters. */
export function bankFromVersion(questionnaire: unknown, adaptive: unknown): { bank: CatBank | null; items: Item[]; problems: string[] } {
  const parsed = parseQuestionnaire(questionnaire);
  if (!parsed.ok) return { bank: null, items: [], problems: parsed.problems };
  const choice = parsed.items.filter((i) => i.type === "choice");
  const other = parsed.items.filter((i) => i.type !== "choice" && i.type !== "display" && i.type !== "group");
  const r = checkBank(adaptive, choice.map((i) => ({ linkId: i.linkId, options: (i.options ?? []).length, required: i.required })));
  const problems = [...r.problems];
  if (other.length) problems.push(`An adaptive questionnaire can only have choice questions (${other.map((i) => i.linkId).join(", ")} are not).`);
  if (parsed.items.some((i) => i.enableWhen?.length)) problems.push("An adaptive questionnaire can't use \"only ask if\" rules: the test decides which questions to ask.");
  return { bank: problems.length ? null : r.bank, items: choice, problems };
}

/** Answer codes -> category numbers (option order). Null when an answer is not one of the question's options. */
export function toCatAnswers(items: Item[], answers: Answers): CatAnswers | null {
  const out: CatAnswers = {};
  for (const [id, v] of Object.entries(answers)) {
    if (v === null || v === undefined) continue;
    const it = items.find((i) => i.linkId === id);
    const k = it ? (it.options ?? []).findIndex((o) => o.code === v) : -1;
    if (k < 0) return null;
    out[id] = k;
  }
  return out;
}
