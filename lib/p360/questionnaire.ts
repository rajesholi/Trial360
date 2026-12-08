// Participant360 questionnaires (Part 46, docs/part46-plan.md): the supported subset of FHIR R4 Questionnaire.
// One file of rules shared by the API (import check), the question screen, the library editor and the tests.
// The database has the same rules (p360_parse_questionnaire, p360_check_answers in
// supabase/migrations/20261222000001_part46_p360_library.sql); tests/fixtures/p360-answer-cases.json runs against both.

export type Lang = "en" | "es";
export type ItemType = "integer" | "decimal" | "boolean" | "choice" | "string" | "text" | "display" | "group";
export type Operator = "exists" | "=" | "!=" | ">" | "<" | ">=" | "<=";
export type Answer = number | boolean | string;
export type Answers = Record<string, Answer | null | undefined>;

export type Condition = { question: string; operator: Operator; answer: Answer; system?: string };
export type Option = { code: string; en: string; es: string | null; system?: string };

/** One question (or group / information text) in display order, groups before their questions. */
export type Item = {
  linkId: string;
  order: number;
  type: ItemType;
  group: string | null;
  prefix: string | null;
  en: string;
  es: string | null;
  required: boolean;
  min: number | null;
  max: number | null;
  slider: boolean;
  options: Option[] | null;
  enableWhen: Condition[] | null;
  enableBehavior: "all" | "any";
};

export const ITEM_TYPES: ItemType[] = ["integer", "decimal", "boolean", "choice", "string", "text", "display", "group"];
export const OPERATORS: Operator[] = ["exists", "=", "!=", ">", "<", ">=", "<="];
const ORDERED: Operator[] = [">", "<", ">=", "<="];

export const URL_TRANSLATION = "http://hl7.org/fhir/StructureDefinition/translation";
export const URL_MIN = "http://hl7.org/fhir/StructureDefinition/minValue";
export const URL_MAX = "http://hl7.org/fhir/StructureDefinition/maxValue";
export const URL_CONTROL = "http://hl7.org/fhir/StructureDefinition/questionnaire-itemControl";
const KNOWN_ITEM_EXT = new Set([URL_MIN, URL_MAX, URL_CONTROL]);
/** Item fields we read, or keep without changing meaning (codes, ids, definitions). */
const ITEM_KEYS = new Set(["linkId", "text", "_text", "type", "required", "enableWhen", "enableBehavior", "answerOption",
  "extension", "item", "prefix", "code", "definition", "id", "repeats", "readOnly"]);
const MAX_ITEMS = 200;
const MAX_TEXT = 2000;
export const MAX_ANSWER_TEXT = 4000;

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" ? v : "");

export function translation(el: unknown, lang: Lang): string | null {
  if (!isObj(el) || !Array.isArray(el.extension)) return null;
  for (const e of el.extension) {
    if (!isObj(e) || e.url !== URL_TRANSLATION || !Array.isArray(e.extension)) continue;
    const parts = e.extension.filter(isObj);
    if (parts.some((p) => p.url === "lang" && p.valueCode === lang)) {
      const c = parts.find((p) => p.url === "content");
      return typeof c?.valueString === "string" ? c.valueString : null;
    }
  }
  return null;
}

function ext(item: Json, url: string): Json | null {
  if (!Array.isArray(item.extension)) return null;
  return (item.extension.find((e) => isObj(e) && e.url === url) as Json | undefined) ?? null;
}

function conditionAnswer(c: Json): { value: Answer | null; system?: string } {
  const key = Object.keys(c).find((k) => k.startsWith("answer"));
  switch (key) {
    case "answerCoding": {
      const coding = isObj(c.answerCoding) ? c.answerCoding : {};
      return { value: typeof coding.code === "string" ? coding.code : null, system: typeof coding.system === "string" ? coding.system : undefined };
    }
    case "answerBoolean": return { value: typeof c.answerBoolean === "boolean" ? c.answerBoolean : null };
    case "answerInteger": return { value: typeof c.answerInteger === "number" ? c.answerInteger : null };
    case "answerDecimal": return { value: typeof c.answerDecimal === "number" ? c.answerDecimal : null };
    case "answerString": return { value: typeof c.answerString === "string" ? c.answerString : null };
    default: return { value: null };
  }
}

export type ParseResult = { ok: true; items: Item[] } | { ok: false; problems: string[] };

/**
 * Reads a FHIR Questionnaire into the ordered item list, or lists every problem in plain English (P46-3: nothing
 * is ever dropped silently). Stricter than the database on extensions and unknown fields, so an import never loses
 * meaning; the database rules are the final gate.
 */
export function parseQuestionnaire(q: unknown): ParseResult {
  const problems: string[] = [];
  const bad = (m: string) => { if (!problems.includes(m)) problems.push(m); };
  if (!isObj(q) || q.resourceType !== "Questionnaire") return { ok: false, problems: ["This is not a FHIR Questionnaire."] };
  if (q.item !== undefined && !Array.isArray(q.item)) return { ok: false, problems: ['"item" must be a list.'] };
  if (Array.isArray(q.contained) && q.contained.length) bad("Answer lists stored inside the file (contained value sets) are not supported.");
  if (Array.isArray(q.extension) && q.extension.length) bad("Questionnaire-level extensions (calculations, variables, pre-fill) are not supported.");
  if (JSON.stringify(q).length > 500_000) bad("The questionnaire is too large.");

  const items: Item[] = [];
  const known: string[] = [];
  let n = 0;

  const readItem = (raw: unknown, group: string | null): Item | null => {
    n += 1;
    if (!isObj(raw)) { bad("Every question must be an object."); return null; }
    const id = str(raw.linkId);
    const label = id || `#${n}`;
    const type = str(raw.type) as ItemType;
    if (!/^[A-Za-z0-9._-]{1,64}$/.test(id)) bad(`Question id "${id}" must be 1 to 64 letters, numbers, dots, dashes or underscores.`);
    if (known.includes(id)) bad(`Question id "${id}" is used twice.`);
    if (!ITEM_TYPES.includes(type)) bad(`Question "${label}": type "${str(raw.type)}" is not supported.`);
    const text = str(raw.text).trim();
    if (type !== "group" && !text) bad(`Question "${label}" has no text.`);
    if (text.length > MAX_TEXT) bad(`Question "${label}": text is longer than ${MAX_TEXT} characters.`);
    for (const k of Object.keys(raw)) if (!ITEM_KEYS.has(k)) bad(`Question "${label}" uses "${k}", which is not supported.`);
    if (raw.repeats === true) bad(`Question "${label}": repeating answers are not supported.`);
    if (raw.readOnly === true) bad(`Question "${label}": read-only questions are not supported.`);
    if (type === "group" && group) bad(`Group "${label}": groups inside groups are not supported.`);
    if (type !== "group" && raw.item !== undefined) bad(`Question "${label}": only groups can contain questions.`);
    if (Array.isArray(raw.extension)) {
      for (const e of raw.extension) {
        const url = isObj(e) ? str(e.url) : "";
        if (!KNOWN_ITEM_EXT.has(url)) bad(`Question "${label}" uses the extension ${url || "(no url)"}, which is not supported.`);
      }
    }

    const minE = ext(raw, URL_MIN);
    const maxE = ext(raw, URL_MAX);
    const min = minE ? (typeof minE.valueInteger === "number" ? minE.valueInteger : typeof minE.valueDecimal === "number" ? minE.valueDecimal : null) : null;
    const max = maxE ? (typeof maxE.valueInteger === "number" ? maxE.valueInteger : typeof maxE.valueDecimal === "number" ? maxE.valueDecimal : null) : null;
    if ((min !== null || max !== null) && type !== "integer" && type !== "decimal") bad(`Question "${label}": a range is only allowed on number questions.`);
    if (min !== null && max !== null && min > max) bad(`Question "${label}": the lowest value is above the highest value.`);
    const ctl = ext(raw, URL_CONTROL);
    const ctlCode = isObj(ctl?.valueCodeableConcept) && Array.isArray(ctl.valueCodeableConcept.coding) && isObj(ctl.valueCodeableConcept.coding[0])
      ? str(ctl.valueCodeableConcept.coding[0].code) : "";
    if (ctl && ctlCode !== "slider") bad(`Question "${label}": display style "${ctlCode}" is not supported (only a slider).`);
    if (ctlCode === "slider" && !(type === "integer" && min !== null && max !== null)) bad(`Question "${label}": a slider needs a whole-number question with a lowest and highest value.`);

    let options: Option[] | null = null;
    if (type === "choice") {
      if (!Array.isArray(raw.answerOption) || raw.answerOption.length === 0) bad(`Question "${label}": a choice question needs answer choices.`);
      options = [];
      for (const o of Array.isArray(raw.answerOption) ? raw.answerOption : []) {
        const coding = isObj(o) && isObj(o.valueCoding) ? o.valueCoding : null;
        if (!coding) { bad(`Question "${label}": only coded answer choices are supported.`); continue; }
        const code = str(coding.code).trim();
        if (!code) bad(`Question "${label}": every answer choice needs a code.`);
        if (options.some((x) => x.code === code)) bad(`Question "${label}": answer code "${code}" is used twice.`);
        if (isObj(o) && "initialSelected" in o) bad(`Question "${label}": pre-selected answers are not allowed.`);
        options.push({ code, en: str(coding.display).trim() || code, es: translation(coding._display, "es"),
          ...(typeof coding.system === "string" ? { system: coding.system } : {}) });
      }
    } else if (raw.answerOption !== undefined) {
      bad(`Question "${label}": only choice questions can have answer choices.`);
    }

    let enableWhen: Condition[] | null = null;
    if (raw.enableWhen !== undefined) {
      if (!Array.isArray(raw.enableWhen)) bad(`Question "${label}": "only ask if" must be a list.`);
      enableWhen = [];
      for (const c of Array.isArray(raw.enableWhen) ? raw.enableWhen : []) {
        if (!isObj(c)) { bad(`Question "${label}": a condition must be an object.`); continue; }
        const question = str(c.question);
        const operator = str(c.operator) as Operator;
        if (!known.includes(question)) bad(`Question "${label}": "only ask if" must refer to an earlier question.`);
        if (!OPERATORS.includes(operator)) bad(`Question "${label}": condition "${str(c.operator)}" is not supported.`);
        const { value, system } = conditionAnswer(c);
        if (value === null) { bad(`Question "${label}": a condition has no supported answer value.`); continue; }
        if (operator === "exists" && typeof value !== "boolean") bad(`Question "${label}": an "answered" condition needs true or false.`);
        if (ORDERED.includes(operator) && typeof value !== "number") bad(`Question "${label}": greater/less conditions need a number.`);
        enableWhen.push({ question, operator, answer: value, ...(system ? { system } : {}) });
      }
      if (!enableWhen.length) enableWhen = null;
    }
    const behavior = raw.enableBehavior === undefined ? "all" : str(raw.enableBehavior);
    if (behavior !== "all" && behavior !== "any") bad(`Question "${label}": enableBehavior must be all or any.`);

    const item: Item = {
      linkId: id, order: n, type, group, prefix: str(raw.prefix).trim() || null, en: text, es: translation(raw._text, "es"),
      required: type !== "display" && type !== "group" && raw.required === true,
      min, max, slider: ctlCode === "slider", options, enableWhen,
      enableBehavior: behavior === "any" ? "any" : "all",
    };
    known.push(id);
    return item;
  };

  for (const top of (q.item as unknown[] | undefined) ?? []) {
    const it = readItem(top, null);
    if (!it) continue;
    items.push(it);
    if (it.type === "group") {
      const kids = isObj(top) && Array.isArray(top.item) ? top.item : [];
      if (!kids.length) bad(`Group "${it.linkId}" has no questions.`);
      for (const k of kids) { const c = readItem(k, it.linkId); if (c) items.push(c); }
    }
  }
  if (n > MAX_ITEMS) bad(`A questionnaire can have at most ${MAX_ITEMS} questions.`);
  return problems.length ? { ok: false, problems } : { ok: true, items };
}

/** One "only ask if" condition (same as p360_q_condition). a = the effective answer, undefined when unanswered or hidden. */
export function conditionHolds(a: Answer | undefined, op: Operator, e: Answer): boolean {
  if (op === "exists") return (a !== undefined) === (e === true);
  if (a === undefined) return op === "!=";
  if (op === "=") return a === e;
  if (op === "!=") return a !== e;
  if (typeof a !== "number" || typeof e !== "number") return false;
  if (op === ">") return a > e;
  if (op === "<") return a < e;
  if (op === ">=") return a >= e;
  if (op === "<=") return a <= e;
  return false;
}

const present = (v: Answer | null | undefined): v is Answer => v !== null && v !== undefined && v !== "";

/** Which questions are shown for these answers (same walk as p360_check_answers). Hidden answers don't count. */
export function visibleItems(items: Item[], answers: Answers): Set<string> {
  const shown = new Set<string>();
  const eff: Record<string, Answer> = {};
  const offGroups = new Set<string>();
  for (const it of items) {
    let on = !(it.group && offGroups.has(it.group));
    if (on && it.enableWhen?.length) {
      const results = it.enableWhen.map((c) => conditionHolds(eff[c.question], c.operator, c.answer));
      on = it.enableBehavior === "any" ? results.some(Boolean) : results.every(Boolean);
    }
    if (it.type === "group") { if (on) shown.add(it.linkId); else offGroups.add(it.linkId); continue; }
    if (!on) continue;
    shown.add(it.linkId);
    const v = answers[it.linkId];
    if (it.type !== "display" && present(v)) eff[it.linkId] = v;
  }
  return shown;
}

export type AnswerProblem = { code: "bad_payload" | "answer_not_expected" | "missing_answer" | "bad_answer" | "out_of_range"; linkId?: string };

/** The server's answer rules (same as p360_check_answers). null = the answers can be saved. */
export function checkAnswers(items: Item[], payload: unknown): AnswerProblem | null {
  if (!isObj(payload)) return { code: "bad_payload" };
  const answerable = new Set(items.filter((i) => i.type !== "display" && i.type !== "group").map((i) => i.linkId));
  for (const k of Object.keys(payload)) if (!answerable.has(k)) return { code: "bad_payload" };
  const answers = payload as Answers;
  const eff: Record<string, Answer> = {};
  const offGroups = new Set<string>();
  for (const it of items) {
    let on = !(it.group && offGroups.has(it.group));
    if (on && it.enableWhen?.length) {
      const results = it.enableWhen.map((c) => conditionHolds(eff[c.question], c.operator, c.answer));
      on = it.enableBehavior === "any" ? results.some(Boolean) : results.every(Boolean);
    }
    if (it.type === "group") { if (!on) offGroups.add(it.linkId); continue; }
    if (it.type === "display") continue;
    const v = answers[it.linkId];
    if (!on) { if (present(v)) return { code: "answer_not_expected", linkId: it.linkId }; continue; }
    if (!present(v)) { if (it.required) return { code: "missing_answer", linkId: it.linkId }; continue; }
    const wrongType =
      (it.type === "integer" && !(typeof v === "number" && Number.isInteger(v))) ||
      (it.type === "decimal" && typeof v !== "number") ||
      (it.type === "boolean" && typeof v !== "boolean") ||
      (it.type === "choice" && !(typeof v === "string" && (it.options ?? []).some((o) => o.code === v))) ||
      ((it.type === "string" || it.type === "text") && !(typeof v === "string" && v.length <= MAX_ANSWER_TEXT));
    if (wrongType) return { code: "bad_answer", linkId: it.linkId };
    if (typeof v === "number" && ((it.min !== null && v < it.min) || (it.max !== null && v > it.max))) return { code: "out_of_range", linkId: it.linkId };
    eff[it.linkId] = v;
  }
  return null;
}

/** Keep only the answers of questions that are shown (hidden answers are cleared, P46-5). */
export function cleanAnswers(items: Item[], answers: Answers): Record<string, Answer> {
  const shown = visibleItems(items, answers);
  const out: Record<string, Answer> = {};
  for (const it of items) {
    const v = answers[it.linkId];
    if (shown.has(it.linkId) && it.type !== "group" && it.type !== "display" && present(v)) out[it.linkId] = v;
  }
  return out;
}

export const itemText = (it: Pick<Item, "en" | "es">, lang: Lang) => (lang === "es" && it.es ? it.es : it.en);
export const optionText = (o: Option, lang: Lang) => (lang === "es" && o.es ? o.es : o.en);

// ── Editor model ↔ FHIR ──────────────────────────────────────────────────────────────────────────────────────────
/** What the library editor works on: questions with groups holding their own questions. */
export type EditItem = Omit<Item, "order" | "group"> & { children?: EditItem[]; extra?: Json };

const PRESERVED = ["code", "definition", "id"];

export function toEditItems(q: unknown): EditItem[] {
  if (!isObj(q) || !Array.isArray(q.item)) return [];
  const parsed = parseQuestionnaire(q);
  if (!parsed.ok) throw new Error(parsed.problems.join(" "));
  const raws = new Map<string, Json>();
  const walk = (list: unknown[]) => list.forEach((r) => { if (isObj(r)) { raws.set(str(r.linkId), r); if (Array.isArray(r.item)) walk(r.item); } });
  walk(q.item);
  const toEdit = (it: Item): EditItem => {
    const raw = raws.get(it.linkId) ?? {};
    const extra: Json = {};
    for (const k of PRESERVED) if (raw[k] !== undefined) extra[k] = raw[k];
    const { order: _o, group: _g, ...rest } = it;
    void _o; void _g;
    return { ...rest, ...(Object.keys(extra).length ? { extra } : {}) };
  };
  const out: EditItem[] = [];
  for (const it of parsed.items) {
    if (!it.group) out.push(it.type === "group" ? { ...toEdit(it), children: [] } : toEdit(it));
    else out.find((g) => g.linkId === it.group)?.children?.push(toEdit(it));
  }
  return out;
}

const translationExt = (es: string | null | undefined) =>
  es ? { extension: [{ url: URL_TRANSLATION, extension: [{ url: "lang", valueCode: "es" }, { url: "content", valueString: es }] }] } : undefined;

function answerKey(type: ItemType | undefined, value: Answer, op: Operator) {
  if (op === "exists" || typeof value === "boolean") return "answerBoolean";
  if (type === "choice") return "answerCoding";
  if (type === "integer") return "answerInteger";
  if (type === "decimal") return "answerDecimal";
  if (typeof value === "number") return Number.isInteger(value) ? "answerInteger" : "answerDecimal";
  return "answerString";
}

/** Editor items back to a FHIR Questionnaire; everything outside "item" in `base` is kept. */
export function toQuestionnaire(base: Json, items: EditItem[]): Json {
  const types = new Map<string, ItemType>();
  const collect = (list: EditItem[]) => list.forEach((i) => { types.set(i.linkId, i.type); if (i.children) collect(i.children); });
  collect(items);
  const one = (it: EditItem): Json => {
    const out: Json = { ...(it.extra ?? {}), linkId: it.linkId, type: it.type };
    if (it.prefix) out.prefix = it.prefix;
    if (it.type !== "group" && it.type !== "display") out.required = it.required;
    if (it.en) out.text = it.en;
    const t = translationExt(it.es);
    if (t) out._text = t;
    const exts: Json[] = [];
    const numKey = it.type === "integer" ? "valueInteger" : "valueDecimal";
    if (it.min !== null && it.min !== undefined) exts.push({ url: URL_MIN, [numKey]: it.min });
    if (it.max !== null && it.max !== undefined) exts.push({ url: URL_MAX, [numKey]: it.max });
    if (it.slider) exts.push({ url: URL_CONTROL, valueCodeableConcept: { coding: [{ system: "http://hl7.org/fhir/questionnaire-item-control", code: "slider" }] } });
    if (exts.length) out.extension = exts;
    if (it.enableWhen?.length) {
      out.enableWhen = it.enableWhen.map((c) => {
        const key = answerKey(types.get(c.question), c.answer, c.operator);
        return { question: c.question, operator: c.operator,
          [key]: key === "answerCoding" ? { ...(c.system ? { system: c.system } : {}), code: c.answer } : c.answer };
      });
      if (it.enableWhen.length > 1) out.enableBehavior = it.enableBehavior;
    }
    if (it.type === "choice") {
      out.answerOption = (it.options ?? []).map((o) => {
        const coding: Json = { ...(o.system ? { system: o.system } : {}), code: o.code, display: o.en };
        const d = translationExt(o.es);
        if (d) coding._display = d;
        return { valueCoding: coding };
      });
    }
    if (it.type === "group") out.item = (it.children ?? []).map(one);
    return out;
  };
  return { ...base, resourceType: "Questionnaire", item: items.map(one) };
}

/** Minutes a participant needs, as a rough guide for the burden check (D23): about 15 seconds per question. */
export function estimateMinutes(items: Item[]): number {
  const n = items.filter((i) => i.type !== "group" && i.type !== "display").length;
  return Math.max(1, Math.round((n * 15) / 60));
}
