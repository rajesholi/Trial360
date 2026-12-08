// Report builder (RPT-05, Part 40). A custom report reads one source of a study through a fixed list of fields; the
// definition only names fields from that list, so it never reaches other columns. Rows are loaded as the caller (RLS)
// and filtered, grouped and sorted here.
import { z } from "zod";
import type { RequestContext } from "./auth";
import { dbError, type StudyRef } from "./db";
import type { Cell, Sheet } from "../xlsx";

import { OPS, SOURCES, type Field, type FieldType, type SourceKey } from "../reportFields";

export { OPS, SOURCES, type FieldType, type SourceKey };

export const REPORT_COLUMNS = "id, owner_id, name, description, shared, definition, row_version, created_at, updated_at";

export const definitionSchema = z.object({
  source: z.enum(Object.keys(SOURCES) as [SourceKey, ...SourceKey[]]),
  columns: z.array(z.string().max(40)).min(1).max(20),
  filters: z.array(z.object({ field: z.string().max(40), op: z.enum(OPS), value: z.string().max(200).default("") }).strict()).max(10).default([]),
  group_by: z.string().max(40).nullable().default(null),
  sort: z.object({ field: z.string().max(40), dir: z.enum(["asc", "desc"]) }).strict().nullable().default(null),
}).strict().superRefine((d, ctx) => {
  const fields: Record<string, Field> = SOURCES[d.source].fields;
  const check = (f: string, path: (string | number)[]) => { if (!(f in fields)) ctx.addIssue({ code: "custom", path, message: `Unknown field "${f}" for ${SOURCES[d.source].label}` }); };
  d.columns.forEach((c, i) => check(c, ["columns", i]));
  if (new Set(d.columns).size !== d.columns.length) ctx.addIssue({ code: "custom", path: ["columns"], message: "A column is listed twice" });
  d.filters.forEach((f, i) => {
    check(f.field, ["filters", i, "field"]);
    if (!["empty", "not_empty"].includes(f.op) && !f.value.trim()) ctx.addIssue({ code: "custom", path: ["filters", i, "value"], message: "Give a value to compare with" });
    if (["before", "after"].includes(f.op) && fields[f.field]?.type === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(f.value)) ctx.addIssue({ code: "custom", path: ["filters", i, "value"], message: "Use a date as YYYY-MM-DD" });
  });
  if (d.group_by) check(d.group_by, ["group_by"]);
  if (d.sort) check(d.sort.field, ["sort", "field"]);
});
export type Definition = z.infer<typeof definitionSchema>;
export type Row = Record<string, string | number | boolean | null>;

const text = (v: Row[string]) => (v === null || v === undefined ? "" : String(v));

/** One filter against one row. Text compares case-insensitively; dates compare on their YYYY-MM-DD day. */
export function matches(row: Row, f: Definition["filters"][number], type: FieldType): boolean {
  const v = row[f.field];
  const empty = v === null || v === undefined || v === "";
  if (f.op === "empty") return empty;
  if (f.op === "not_empty") return !empty;
  if (empty) return f.op === "is_not";
  const want = f.value.trim().toLowerCase();
  if (type === "boolean") {
    const b = ["yes", "true", "1"].includes(want);
    return f.op === "is" ? v === b : f.op === "is_not" ? v !== b : false;
  }
  if (type === "number") {
    const n = Number(want);
    if (f.op === "before") return Number(v) < n;
    if (f.op === "after") return Number(v) > n;
  }
  const have = type === "date" ? text(v).slice(0, 10) : text(v).toLowerCase();
  switch (f.op) {
    case "is": return have === want;
    case "is_not": return have !== want;
    case "contains": return have.includes(want);
    case "before": return have < want;
    case "after": return have > want;
  }
  return false;
}

/** Applies filters, grouping and sort; returns column headers and rows ready for a table or a sheet. */
export function evaluate(def: Definition, rows: Row[]): { columns: string[]; rows: Cell[][]; total: number } {
  const fields: Record<string, Field> = SOURCES[def.source].fields;
  const kept = rows.filter((r) => def.filters.every((f) => matches(r, f, fields[f.field].type)));
  if (def.group_by) {
    const counts = new Map<string, number>();
    for (const r of kept) { const k = text(r[def.group_by]) || "(blank)"; counts.set(k, (counts.get(k) ?? 0) + 1); }
    const out = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    return { columns: [fields[def.group_by].label, "Count"], rows: out.map(([k, n]) => [k, n]), total: kept.length };
  }
  if (def.sort) {
    const { field, dir } = def.sort;
    const t = fields[field].type;
    kept.sort((a, b) => {
      const x = a[field], y = b[field];
      if (x === y) return 0;
      if (x === null || x === undefined || x === "") return 1;
      if (y === null || y === undefined || y === "") return -1;
      const c = t === "number" ? Number(x) - Number(y) : text(x).localeCompare(text(y), undefined, { numeric: true });
      return dir === "asc" ? c : -c;
    });
  }
  const show = (v: Row[string], t: FieldType): Cell => (t === "boolean" ? (v ? "Yes" : "No") : v);
  return { columns: def.columns.map((c) => fields[c].label), rows: kept.map((r) => def.columns.map((c) => show(r[c], fields[c].type))), total: kept.length };
}

const MAX_ROWS = 50000;

/** Loads a source's rows for a study as the caller, flattened to the source's fields. */
export async function loadRows(ctx: RequestContext, study: StudyRef, source: SourceKey): Promise<Row[]> {
  const [countries, sites] = await Promise.all([
    ctx.db.from("study_countries").select("id, country_code").eq("study_id", study.id),
    ctx.db.from("study_sites").select("id, site_number, display_name").eq("study_id", study.id),
  ]);
  if (countries.error) throw dbError(countries.error);
  if (sites.error) throw dbError(sites.error);
  const country = new Map((countries.data ?? []).map((c) => [c.id, c.country_code as string]));
  const site = new Map((sites.data ?? []).map((s) => [s.id, [s.site_number, s.display_name].filter(Boolean).join(" ")]));
  const place = (r: { study_country_id: string | null; study_site_id: string | null }) =>
    ({ country: r.study_country_id ? country.get(r.study_country_id) ?? null : null, site: r.study_site_id ? site.get(r.study_site_id) ?? null : null });

  if (source === "documents") {
    const { data, error } = await ctx.db.from("documents")
      .select("document_number, custom_file_name, artifact_num, artifact_name, zone, status, owner, author, version, file_name, created_at, approved_at, effective_date, expiry_date, received_date, checked_out_by, study_country_id, study_site_id")
      .eq("org_id", study.org_id).eq("study_id", study.study_id).is("deleted_at", null).limit(MAX_ROWS);
    if (error) throw dbError(error);
    return (data ?? []).map((d) => ({
      document_number: d.document_number, title: d.custom_file_name || d.artifact_name, artifact_num: d.artifact_num, artifact_name: d.artifact_name,
      zone: d.zone ?? d.artifact_num?.split(".")[0] ?? null, status: d.status, ...place(d), owner: d.owner, author: d.author, version: d.version,
      file_name: d.file_name, created_at: d.created_at, approved_at: d.approved_at, effective_date: d.effective_date, expiry_date: d.expiry_date,
      received_date: d.received_date, checked_out: !!d.checked_out_by,
    }));
  }
  if (source === "placeholders") {
    const { data, error } = await ctx.db.from("placeholders")
      .select("artifact_num, artifact_name, title, level, status, due_date, responsible_org, source, created_at, study_country_id, study_site_id")
      .eq("study_id", study.id).limit(MAX_ROWS);
    if (error) throw dbError(error);
    return (data ?? []).map((p) => ({ artifact_num: p.artifact_num, artifact_name: p.artifact_name, title: p.title, level: p.level, ...place(p), status: p.status,
      due_date: p.due_date, responsible_org: p.responsible_org, source: p.source, created_at: p.created_at }));
  }
  const { data, error } = await ctx.db.from("document_tasks")
    .select("task_type, status, document_id, assignee_role, due_at, outcome, cycle, created_at, completed_at").eq("study_id", study.id).limit(MAX_ROWS);
  if (error) throw dbError(error);
  const ids = [...new Set((data ?? []).map((t) => t.document_id).filter(Boolean))];
  const titles = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 500) {
    const { data: docs, error: docErr } = await ctx.db.from("documents").select("id, document_number, custom_file_name, artifact_name").in("id", ids.slice(i, i + 500));
    if (docErr) throw dbError(docErr);
    for (const d of docs ?? []) titles.set(d.id, [d.document_number, d.custom_file_name || d.artifact_name].filter(Boolean).join(" "));
  }
  const now = Date.now();
  return (data ?? []).map((t) => ({ task_type: t.task_type, status: t.status, document: t.document_id ? titles.get(t.document_id) ?? null : null,
    assignee_role: t.assignee_role, due_at: t.due_at, overdue: t.status === "open" && !!t.due_at && Date.parse(t.due_at) < now, outcome: t.outcome,
    cycle: t.cycle, created_at: t.created_at, completed_at: t.completed_at }));
}

export function reportSheets(name: string, study: StudyRef, def: Definition, result: ReturnType<typeof evaluate>): Sheet[] {
  const fields: Record<string, Field> = SOURCES[def.source].fields;
  const filters = def.filters.map((f) => `${fields[f.field].label} ${f.op.replace("_", " ")}${["empty", "not_empty"].includes(f.op) ? "" : ` "${f.value}"`}`);
  return [
    { name: "Report", columns: result.columns, rows: result.rows },
    { name: "Definition", columns: ["Item", "Value"], rows: [["Report", name], ["Study", study.study_id], ["Source", SOURCES[def.source].label],
      ["Filters", filters.join("; ") || "None"], ["Count by", def.group_by ? fields[def.group_by].label : "-"], ["Rows", result.total], ["Generated (UTC)", new Date()]] },
  ];
}
