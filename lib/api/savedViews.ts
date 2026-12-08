import { z } from "zod";

// A Navigator view as the browser holds it: tree selections, tile, level, search, filters, sort, columns, density.
export const viewSchema = z.object({
  chips: z.array(z.object({ field: z.string().max(20), value: z.string().max(100), label: z.string().max(300) }).strict()).max(10).default([]),
  status: z.string().max(40).nullable().default(null),
  level: z.string().max(20).default(""),
  historical: z.boolean().default(false),
  search: z.string().max(200).default(""),
  inside: z.boolean().default(false),
  rules: z.array(z.object({ column: z.string().max(40), op: z.string().max(20), value: z.string().max(200) }).strict()).max(20).default([]),
  sort: z.object({ column: z.string().max(40), dir: z.enum(["asc", "desc"]) }).strict().nullable().default(null),
  columns: z.array(z.string().max(40)).max(30).default([]),
  density: z.enum(["comfortable", "compact"]).default("comfortable"),
}).strict();
