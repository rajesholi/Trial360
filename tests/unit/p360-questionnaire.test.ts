// Part 46: Participant360 questionnaire rules (FHIR subset). The answer cases are shared with the database test
// (tests/integration/p360-library.test.ts), so the screen, the API and the database agree.
// Requirements (Participant360 URS, docs/participant360/validation/requirements.csv): PTP-06, PTP-09, PTP-44
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  checkAnswers, cleanAnswers, conditionHolds, parseQuestionnaire, toEditItems, toQuestionnaire, visibleItems, type Item,
} from "@/lib/p360/questionnaire";

const sample = JSON.parse(readFileSync("lib/p360/samples/daily-symptom-diary.json", "utf8"));
const fixture = JSON.parse(readFileSync("tests/fixtures/p360-answer-cases.json", "utf8"));
const questionnaires: Record<string, unknown> = { sample, logic: fixture.questionnaires.logic };
const itemsOf = (q: unknown): Item[] => {
  const r = parseQuestionnaire(q);
  if (!r.ok) throw new Error(r.problems.join("; "));
  return r.items;
};

describe("parseQuestionnaire", () => {
  it("reads the sample diary in order, groups before their questions, with Spanish text", () => {
    const items = itemsOf(sample);
    expect(items.map((i) => i.linkId)).toEqual(["any_symptoms", "symptoms", "worst_pain", "nausea", "sleep_hours", "notes"]);
    const pain = items.find((i) => i.linkId === "worst_pain")!;
    expect(pain).toMatchObject({ type: "integer", group: "symptoms", min: 0, max: 10, slider: true, required: true });
    expect(pain.es).toContain("peor dolor");
    expect(items.find((i) => i.linkId === "nausea")!.options!.map((o) => o.es)).toEqual(["Ninguna", "Leve", "Moderada", "Fuerte"]);
  });

  it("lists every unsupported feature instead of dropping it", () => {
    const r = parseQuestionnaire({
      resourceType: "Questionnaire",
      extension: [{ url: "http://hl7.org/fhir/uv/sdc/StructureDefinition/sdc-questionnaire-variable" }],
      item: [
        { linkId: "a", type: "attachment", text: "Photo" },
        { linkId: "b", type: "choice", text: "Pick", answerValueSet: "http://loinc.org/vs/LL1" },
        { linkId: "c", type: "integer", text: "Score", extension: [{ url: "http://hl7.org/fhir/uv/sdc/StructureDefinition/sdc-questionnaire-calculatedExpression" }] },
        { linkId: "d", type: "string", text: "Name", initial: [{ valueString: "x" }] },
        { linkId: "e", type: "boolean", text: "Again?", repeats: true },
      ],
    });
    expect(r.ok).toBe(false);
    const all = (r as { problems: string[] }).problems.join("\n");
    expect(all).toMatch(/Questionnaire-level extensions/);
    expect(all).toMatch(/"a": type "attachment" is not supported/);
    expect(all).toMatch(/"b" uses "answerValueSet"/);
    expect(all).toMatch(/calculatedExpression, which is not supported/);
    expect(all).toMatch(/"d" uses "initial"/);
    expect(all).toMatch(/"e": repeating answers/);
  });

  it("refuses duplicate ids, forward references, nested groups, pre-selected and empty choices", () => {
    const r = parseQuestionnaire({
      resourceType: "Questionnaire",
      item: [
        { linkId: "x", type: "boolean", text: "A", enableWhen: [{ question: "y", operator: "=", answerBoolean: true }] },
        { linkId: "y", type: "boolean", text: "B" },
        { linkId: "y", type: "boolean", text: "C" },
        { linkId: "g", type: "group", item: [{ linkId: "g2", type: "group", item: [{ linkId: "z", type: "string", text: "Z" }] }] },
        { linkId: "c", type: "choice", text: "Pick", answerOption: [{ valueCoding: { code: "1" }, initialSelected: true }] },
        { linkId: "c2", type: "choice", text: "Pick" },
        { linkId: "r", type: "integer", text: "R", enableWhen: [{ question: "y", operator: ">", answerBoolean: true }] },
      ],
    });
    const all = (r as { problems: string[] }).problems.join("\n");
    expect(all).toMatch(/"x": "only ask if" must refer to an earlier question/);
    expect(all).toMatch(/"y" is used twice/);
    expect(all).toMatch(/groups inside groups/);
    expect(all).toMatch(/pre-selected answers are not allowed/);
    expect(all).toMatch(/"c2": a choice question needs answer choices/);
    expect(all).toMatch(/greater\/less conditions need a number/);
  });

  it("refuses something that is not a Questionnaire", () => {
    expect(parseQuestionnaire({ resourceType: "Patient" })).toEqual({ ok: false, problems: ["This is not a FHIR Questionnaire."] });
    expect(parseQuestionnaire(null).ok).toBe(false);
  });
});

describe("answer rules (shared cases with the database)", () => {
  for (const c of fixture.cases as { q: string; name: string; payload: unknown; expect: string | null }[]) {
    it(`${c.q}: ${c.name}`, () => {
      const problem = checkAnswers(itemsOf(questionnaires[c.q]), c.payload);
      expect(problem?.code ?? null).toBe(c.expect);
    });
  }
});

describe("conditions and visibility", () => {
  it("treats != as true when unanswered and greater/less as false for text", () => {
    expect(conditionHolds(undefined, "!=", "a")).toBe(true);
    expect(conditionHolds(undefined, "=", "a")).toBe(false);
    expect(conditionHolds("5", ">", 3)).toBe(false);
    expect(conditionHolds(5, "exists", true)).toBe(true);
    expect(conditionHolds(undefined, "exists", false)).toBe(true);
  });

  it("hides a group and its questions, and clears answers to hidden questions", () => {
    const items = itemsOf(sample);
    expect(visibleItems(items, { any_symptoms: false }).has("worst_pain")).toBe(false);
    expect(visibleItems(items, { any_symptoms: true }).has("worst_pain")).toBe(true);
    expect(cleanAnswers(items, { any_symptoms: false, worst_pain: 7, nausea: "mild", sleep_hours: 8, notes: "" }))
      .toEqual({ any_symptoms: false, sleep_hours: 8 });
  });
});

describe("editor round trip", () => {
  it("sample → editor items → FHIR gives back the same questionnaire", () => {
    const back = toQuestionnaire({ ...sample, item: undefined }, toEditItems(sample));
    expect(back).toEqual(sample);
  });

  it("the logic fixture survives the round trip (conditions keep their answer types)", () => {
    const q = fixture.questionnaires.logic;
    const back = toQuestionnaire({ ...q, item: undefined }, toEditItems(q));
    expect(itemsOf(back)).toEqual(itemsOf(q));
  });

  it("keeps codes and definitions on questions", () => {
    const q = { resourceType: "Questionnaire", item: [{ linkId: "a", type: "integer", text: "Steps", required: false,
      code: [{ system: "http://loinc.org", code: "41950-7" }] }] };
    expect(toQuestionnaire({ resourceType: "Questionnaire" }, toEditItems(q))).toEqual(q);
  });
});
