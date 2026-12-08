// Part 68 (docs/part68-plan.md): the source document content model, its validator and the library of common
// assessments. Shared by the API (validation before save and approval), the AI draft, the PDF builder and the page.
// A version's content: visits (with their timing and the assessments done at each one, in order) and assessments
// (with their fields). Keys are stable so later parts (64c visit checklist) can point at them.
import { z } from "zod";

export const FIELD_TYPES = ["text", "long_text", "number", "date", "time", "yes_no", "choice", "multi_choice", "checkbox", "initials"] as const;
export type FieldType = (typeof FIELD_TYPES)[number];
export const FIELD_TYPE_LABEL: Record<FieldType, string> = {
  text: "Short text", long_text: "Long text", number: "Number", date: "Date", time: "Time", yes_no: "Yes / No",
  choice: "One choice", multi_choice: "Several choices", checkbox: "Tick box", initials: "Initials",
};
// Same list as the delegation log (Part 64a), so a later visit checklist can check delegation per assessment.
export const TASK_CODES = ["consent", "eligibility", "medical_history", "physical_exam", "vitals", "ecg", "sample_collection",
  "sample_processing", "ip_dispensing", "ip_accountability", "ae_assessment", "crf_entry", "questionnaires", "scheduling", "other"] as const;

export const LIMITS = { visits: 40, assessments: 80, fields: 40, options: 30 };
const key = z.string().regex(/^[a-z0-9_-]{1,40}$/, "Invalid key");
const text = (max: number) => z.string().trim().max(max);
/** Where an item came from when the AI drafted it; `confirmed` once a person has checked or edited it. */
const aiMark = z.object({ pages: z.array(z.number().int().min(1).max(5000)).max(20).default([]), confirmed: z.boolean().default(false), note: text(500).optional() }).strict().optional();

export const FieldSchema = z.object({
  key,
  label: text(120).min(1, "Every field needs a label"),
  type: z.enum(FIELD_TYPES),
  unit: text(30).optional(),
  options: z.array(text(80).min(1)).max(LIMITS.options).optional(),
  required: z.boolean().default(true),
  crf_field: text(80).optional(),
  help: text(300).optional(),
  ai: aiMark,
}).strict();

export const AssessmentSchema = z.object({
  key,
  name: text(120).min(2, "Every assessment needs a name"),
  task_code: z.enum(TASK_CODES).nullable().optional(),
  protocol_ref: text(120).optional(),
  instructions: text(1000).optional(),
  fields: z.array(FieldSchema).max(LIMITS.fields, `An assessment can have up to ${LIMITS.fields} fields`),
  ai: aiMark,
}).strict();

// Part 69b: how a visit's date is worked out (docs/part69-plan.md, "Scheduling rules"). Missing = fixed.
//   fixed      study day from Cycle 1 Day 1 (Day 1 = that date, Day 15 = +14 days, negative = before Day 1)
//   cycle      repeats every cycle; `day` is the day within the cycle (Day 1, Day 8, Day 15)
//   eot        end of treatment; its date is entered by staff and starts the follow-up visits
//   follow_up  `day` = days after the end of treatment; the last one repeats if the schedule says so
export const VISIT_KINDS = ["fixed", "cycle", "eot", "follow_up"] as const;
export type VisitKind = (typeof VISIT_KINDS)[number];
export const VISIT_KIND_LABEL: Record<VisitKind, string> = { fixed: "Study day", cycle: "Every cycle", eot: "End of treatment", follow_up: "Follow-up" };

export const VisitSchema = z.object({
  key,
  code: text(20).min(1, "Every visit needs a code"),
  name: text(120).min(2, "Every visit needs a name"),
  kind: z.enum(VISIT_KINDS).optional(),
  day: z.number().int().min(-3650).max(3650).nullable(),
  window_before: z.number().int().min(0).max(365).default(0),
  window_after: z.number().int().min(0).max(365).default(0),
  timing_label: text(80).optional(),
  assessments: z.array(key).max(LIMITS.assessments),
  notes: text(1000).optional(),
  ai: aiMark,
}).strict();

// Part 69b: the study's visit schedule rules (set once at study setup; approved by the PI with the plan).
export const CYCLE_ANCHORS = ["previous_actual", "planned"] as const;
export type CycleAnchor = (typeof CYCLE_ANCHORS)[number];
export const ScheduleSchema = z.object({
  cycle_length_days: z.number().int().min(1).max(365).nullable().optional(),
  max_cycles: z.number().int().min(1).max(200).nullable().optional(),
  /** previous_actual: a cycle counts from the actual start of the one before (a delay moves the later cycles).
   *  planned: every cycle counts from Cycle 1 Day 1 (a delay does not move the later cycles). No default. */
  cycle_anchor: z.enum(CYCLE_ANCHORS).nullable().optional(),
  /** The last follow-up visit repeats every N days, up to follow_up_max times in all. */
  follow_up_every_days: z.number().int().min(1).max(3650).nullable().optional(),
  follow_up_max: z.number().int().min(1).max(200).nullable().optional(),
}).strict();
export type Schedule = z.infer<typeof ScheduleSchema>;

export const ContentSchema = z.object({
  schedule: ScheduleSchema.optional(),
  visits: z.array(VisitSchema).max(LIMITS.visits, `Up to ${LIMITS.visits} visits`),
  assessments: z.array(AssessmentSchema).max(LIMITS.assessments, `Up to ${LIMITS.assessments} assessments`),
  uncertain: z.array(z.object({ text: text(500).min(1), page: z.number().int().min(1).nullable().optional() }).strict()).max(50).optional(),
}).strict();

export type Field = z.infer<typeof FieldSchema>;
export type Assessment = z.infer<typeof AssessmentSchema>;
export type Visit = z.infer<typeof VisitSchema>;
export type Content = z.infer<typeof ContentSchema>;
export const EMPTY_CONTENT: Content = { visits: [], assessments: [] };

/** Rules the schema can't express. Returns plain-English problems (empty = fine). `forApproval` adds the approval rules. */
export function contentProblems(c: Content, forApproval = false): string[] {
  const out: string[] = [];
  const dup = (list: string[]) => list.filter((v, i) => list.indexOf(v) !== i);
  const aKeys = new Set(c.assessments.map((a) => a.key));
  for (const k of new Set(dup(c.visits.map((v) => v.key)))) out.push(`Two visits share the key ${k}`);
  for (const k of new Set(dup(c.assessments.map((a) => a.key)))) out.push(`Two assessments share the key ${k}`);
  for (const code of new Set(dup(c.visits.map((v) => v.code.toLowerCase())))) out.push(`Two visits have the code ${code.toUpperCase()}`);
  for (const v of c.visits) {
    for (const k of v.assessments) if (!aKeys.has(k)) out.push(`Visit ${v.code} lists an assessment that does not exist`);
    if (new Set(v.assessments).size !== v.assessments.length) out.push(`Visit ${v.code} lists the same assessment twice`);
    // Part 69b: a schedule-only plan (no assessments at all) and follow-up contacts don't need assessments.
    if (forApproval && v.assessments.length === 0 && c.assessments.length > 0 && v.kind !== "follow_up") out.push(`Visit ${v.code} has no assessments`);
  }
  out.push(...scheduleProblems(c));
  for (const a of c.assessments) {
    for (const k of new Set(dup(a.fields.map((f) => f.key)))) out.push(`${a.name}: two fields share the key ${k}`);
    for (const f of a.fields) {
      if ((f.type === "choice" || f.type === "multi_choice") && (f.options?.length ?? 0) < 2) out.push(`${a.name}: "${f.label}" needs at least two options`);
    }
    if (forApproval && a.fields.length === 0) out.push(`${a.name} has no fields`);
  }
  if (forApproval) {
    if (c.visits.length === 0) out.push("Add at least one visit");
    const unchecked = [...c.visits, ...c.assessments].filter((x) => x.ai && !x.ai.confirmed).length;
    if (unchecked) out.push(`${unchecked} AI-drafted ${unchecked === 1 ? "item has" : "items have"} not been checked by a person yet`);
  }
  return out;
}

/** Parses and checks content; throws a readable message for the API. */
export function parseContent(raw: unknown, forApproval = false): { content: Content; problems: string[] } {
  const r = ContentSchema.safeParse(raw);
  if (!r.success) {
    const i = r.error.issues[0];
    const where = i.path.length ? ` (${i.path.join(" > ")})` : "";
    throw new Error(`${i.message}${where}`);
  }
  return { content: r.data, problems: contentProblems(r.data, forApproval) };
}

export function timingText(v: Pick<Visit, "day" | "window_before" | "window_after" | "timing_label"> & { kind?: VisitKind }): string {
  if (v.timing_label) return v.timing_label;
  if (v.kind === "eot") return "End of treatment";
  if (v.day === null) return "Unscheduled";
  const w = v.window_before === v.window_after
    ? (v.window_before ? ` ± ${v.window_before} d` : "")
    : ` (-${v.window_before} / +${v.window_after} d)`;
  if (v.kind === "cycle") return `Cycle day ${v.day}${w}`;
  if (v.kind === "follow_up") return `${v.day} d after EOT${w}`;
  return `Day ${v.day}${w}`;
}

/** Part 69b: an approved version with visits but no assessments only gives visit dates (no worksheets). */
export const isScheduleOnly = (c: Pick<Content, "assessments">) => c.assessments.length === 0;

/** Part 69b: the schedule rules' own checks (plain English, as the rest). */
export function scheduleProblems(c: Content): string[] {
  const out: string[] = [];
  const s = c.schedule ?? {};
  const cycle = c.visits.filter((v) => v.kind === "cycle");
  const eot = c.visits.filter((v) => v.kind === "eot");
  const fu = c.visits.filter((v) => v.kind === "follow_up");
  if (cycle.length) {
    if (!s.cycle_length_days) out.push("Enter the cycle length in days (Schedule rules)");
    if (!s.cycle_anchor) out.push("Choose what the next cycle counts from (Schedule rules)");
    for (const v of cycle) {
      if (v.day === null || v.day < 1) out.push(`Visit ${v.code}: a cycle visit needs a day within the cycle (1 or more)`);
      else if (s.cycle_length_days && v.day > s.cycle_length_days) out.push(`Visit ${v.code}: day ${v.day} is after the end of a ${s.cycle_length_days}-day cycle`);
    }
  }
  if (eot.length > 1) out.push("Only one visit can be the end of treatment");
  if (fu.length && !eot.length) out.push("Follow-up visits count from the end of treatment: add an end-of-treatment visit");
  for (const v of fu) if (v.day === null || v.day < 1) out.push(`Visit ${v.code}: a follow-up needs the number of days after the end of treatment`);
  if ((s.follow_up_every_days || s.follow_up_max) && !fu.length) out.push("Follow-up repeats are set but there is no follow-up visit");
  return out;
}

export function newKey(prefix: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  for (let i = 1; ; i++) { const k = `${prefix}${i}`; if (!used.has(k)) return k; }
}

// ---------------------------------------------------------------------------------------------------------------
// Library of common assessments with their usual fields (the site edits them to match the protocol and CRF).
type LibField = Omit<Field, "key" | "required"> & { required?: boolean };
type LibItem = { name: string; task_code: Assessment["task_code"]; instructions?: string; fields: LibField[] };
const YN: LibField["type"] = "yes_no";
export const ASSESSMENT_LIBRARY: LibItem[] = [
  { name: "Informed consent", task_code: "consent", instructions: "Consent obtained before any study procedure.", fields: [
    { label: "ICF version / date", type: "text" }, { label: "Date signed by participant", type: "date" }, { label: "Time signed", type: "time" },
    { label: "Consent obtained by", type: "text" }, { label: "Copy given to participant", type: YN }, { label: "Questions answered before signing", type: YN }] },
  { name: "Eligibility", task_code: "eligibility", fields: [
    { label: "All inclusion criteria met", type: YN }, { label: "No exclusion criteria met", type: YN },
    { label: "Eligibility confirmed by investigator", type: "initials" }, { label: "Comments", type: "long_text", required: false }] },
  { name: "Demographics", task_code: "medical_history", fields: [
    { label: "Date of birth", type: "date" }, { label: "Sex", type: "choice", options: ["Female", "Male"] },
    { label: "Ethnicity", type: "choice", options: ["Hispanic or Latino", "Not Hispanic or Latino", "Not reported"] }, { label: "Race", type: "text" }] },
  { name: "Medical history", task_code: "medical_history", fields: [
    { label: "Medical history reviewed", type: YN }, { label: "Changes since last visit", type: YN }, { label: "Details", type: "long_text", required: false }] },
  { name: "Physical examination", task_code: "physical_exam", fields: [
    { label: "Examination done", type: YN }, { label: "Result", type: "choice", options: ["Normal", "Abnormal, not clinically significant", "Abnormal, clinically significant"] },
    { label: "Abnormal findings", type: "long_text", required: false }] },
  { name: "Vital signs", task_code: "vitals", instructions: "Seated, after 5 minutes of rest.", fields: [
    { label: "Time", type: "time" }, { label: "Systolic blood pressure", type: "number", unit: "mmHg" }, { label: "Diastolic blood pressure", type: "number", unit: "mmHg" },
    { label: "Heart rate", type: "number", unit: "bpm" }, { label: "Temperature", type: "number", unit: "°C" }, { label: "Respiratory rate", type: "number", unit: "/min", required: false }] },
  { name: "Height and weight", task_code: "vitals", fields: [{ label: "Height", type: "number", unit: "cm" }, { label: "Weight", type: "number", unit: "kg" }] },
  { name: "12-lead ECG", task_code: "ecg", fields: [
    { label: "Time", type: "time" }, { label: "Result", type: "choice", options: ["Normal", "Abnormal, not clinically significant", "Abnormal, clinically significant"] },
    { label: "QTcF", type: "number", unit: "ms", required: false }, { label: "Reviewed by investigator", type: "initials" }] },
  { name: "Laboratory samples", task_code: "sample_collection", fields: [
    { label: "Samples collected", type: YN }, { label: "Collection time", type: "time" }, { label: "Fasting", type: YN, required: false },
    { label: "Accession / requisition number", type: "text" }, { label: "Reason if not collected", type: "text", required: false }] },
  { name: "Pregnancy test", task_code: "sample_collection", fields: [
    { label: "Applicable (participant of childbearing potential)", type: YN }, { label: "Test type", type: "choice", options: ["Urine", "Serum"] },
    { label: "Result", type: "choice", options: ["Negative", "Positive"] }] },
  { name: "Concomitant medications", task_code: "medical_history", fields: [
    { label: "Concomitant medications reviewed", type: YN }, { label: "Changes since last visit", type: YN }, { label: "Details", type: "long_text", required: false }] },
  { name: "Adverse events", task_code: "ae_assessment", fields: [
    { label: "Adverse events asked about", type: YN }, { label: "Any new or ongoing adverse events", type: YN }, { label: "Details recorded on AE log", type: YN, required: false }] },
  { name: "Study drug dispensing", task_code: "ip_dispensing", fields: [
    { label: "Kit / bottle number", type: "text" }, { label: "Quantity dispensed", type: "number" }, { label: "Dispensed by", type: "initials" }] },
  { name: "Study drug return and compliance", task_code: "ip_accountability", fields: [
    { label: "Quantity returned", type: "number" }, { label: "Doses missed", type: "number", required: false }, { label: "Compliance comment", type: "text", required: false }] },
  { name: "Questionnaires", task_code: "questionnaires", fields: [
    { label: "Questionnaires completed", type: YN }, { label: "Reason if not completed", type: "text", required: false }] },
  { name: "Next visit scheduled", task_code: "scheduling", fields: [{ label: "Next visit date", type: "date" }, { label: "Time", type: "time", required: false }] },
];

/** A library item as a new assessment with fresh keys. */
export function fromLibrary(item: LibItem, taken: Iterable<string>): Assessment {
  return {
    key: newKey("a", taken), name: item.name, task_code: item.task_code ?? null, instructions: item.instructions,
    fields: item.fields.map((f, i) => ({ ...f, key: `f${i + 1}`, required: f.required ?? true })),
  };
}
