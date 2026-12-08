// Report builder engine (RPT-05, Part 40): definitions only name listed fields; filters, grouping and sort.
import { describe, expect, it } from "vitest";
import { definitionSchema, evaluate, type Row } from "@/lib/api/reportBuilder";

const rows: Row[] = [
  { title: "Protocol v2", status: "Approved", country: "US", zone: "02", expiry_date: null, approved_at: "2026-03-01T10:00:00Z", checked_out: false },
  { title: "CV Smith", status: "Approved", country: "DE", zone: "05", expiry_date: "2026-12-31", approved_at: "2026-05-20T10:00:00Z", checked_out: true },
  { title: "CV Jones", status: "Draft", country: "US", zone: "05", expiry_date: "2025-12-31", approved_at: null, checked_out: false },
];
const def = (d: Record<string, unknown>) => definitionSchema.parse({ source: "documents", columns: ["title"], ...d });

describe("definition", () => {
  it("refuses fields the source does not list", () => {
    expect(definitionSchema.safeParse({ source: "documents", columns: ["file_path"] }).success).toBe(false);
    expect(definitionSchema.safeParse({ source: "documents", columns: ["title"], filters: [{ field: "deleted_by", op: "is", value: "x" }] }).success).toBe(false);
    expect(definitionSchema.safeParse({ source: "tasks", columns: ["title"] }).success).toBe(false);
    expect(definitionSchema.safeParse({ source: "documents", columns: ["title", "title"] }).success).toBe(false);
  });
  it("needs a value except for empty / not empty, and dates as YYYY-MM-DD", () => {
    expect(definitionSchema.safeParse({ source: "documents", columns: ["title"], filters: [{ field: "status", op: "is", value: "" }] }).success).toBe(false);
    expect(definitionSchema.safeParse({ source: "documents", columns: ["title"], filters: [{ field: "expiry_date", op: "empty" }] }).success).toBe(true);
    expect(definitionSchema.safeParse({ source: "documents", columns: ["title"], filters: [{ field: "expiry_date", op: "before", value: "31/12/2026" }] }).success).toBe(false);
  });
});

describe("evaluate", () => {
  it("filters case-insensitively; all filters must match", () => {
    const r = evaluate(def({ filters: [{ field: "status", op: "is", value: "approved" }, { field: "country", op: "is", value: "us" }] }), rows);
    expect(r.rows).toEqual([["Protocol v2"]]);
  });
  it("contains, empty and date comparisons", () => {
    expect(evaluate(def({ filters: [{ field: "title", op: "contains", value: "cv" }] }), rows).total).toBe(2);
    expect(evaluate(def({ filters: [{ field: "expiry_date", op: "empty" }] }), rows).rows).toEqual([["Protocol v2"]]);
    expect(evaluate(def({ filters: [{ field: "expiry_date", op: "before", value: "2026-10-22" }] }), rows).rows).toEqual([["CV Jones"]]);
    expect(evaluate(def({ filters: [{ field: "approved_at", op: "after", value: "2026-04-01" }] }), rows).rows).toEqual([["CV Smith"]]);
  });
  it("yes/no fields", () => {
    expect(evaluate(def({ columns: ["title", "checked_out"], filters: [{ field: "checked_out", op: "is", value: "yes" }] }), rows).rows).toEqual([["CV Smith", "Yes"]]);
  });
  it("counts by a field, largest first", () => {
    const r = evaluate(def({ group_by: "zone" }), rows);
    expect(r.columns).toEqual(["Zone", "Count"]);
    expect(r.rows).toEqual([["05", 2], ["02", 1]]);
  });
  it("sorts with blanks last", () => {
    const r = evaluate(def({ columns: ["title", "expiry_date"], sort: { field: "expiry_date", dir: "asc" } }), rows);
    expect(r.rows.map((x) => x[0])).toEqual(["CV Jones", "CV Smith", "Protocol v2"]);
    const d = evaluate(def({ columns: ["title"], sort: { field: "title", dir: "desc" } }), rows);
    expect(d.rows.map((x) => x[0])).toEqual(["Protocol v2", "CV Smith", "CV Jones"]);
  });
  it("labels the columns", () => {
    expect(evaluate(def({ columns: ["title", "status"] }), rows).columns).toEqual(["Title", "Status"]);
  });
});
