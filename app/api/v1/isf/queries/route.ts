import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { handle, parseBody } from "@/lib/api/http";
import { isfDbError, uuid } from "../_lib/isf";

const schema = z.object({
  site_id: uuid,
  study_id: uuid,
  query_number: z.string().trim().max(50).default(""),
  description: z.string().trim().min(3, "Describe the query (at least 3 characters)").max(4000),
  raised_by_name: z.string().trim().max(200).default(""),
  assigned_to_name: z.string().trim().max(200).default(""),
  priority: z.enum(["High", "Medium", "Low"]).default("Medium"),
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD").nullable().default(null),
  document_id: uuid.nullable().default(null),
}).strict();

// Raise an ISF query (monitoring or internal). Server time and raiser are stamped by the database.
export const POST = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const b = await parseBody(req, schema);
  const { data, error } = await ctx.db.rpc("isf_add_query", {
    p_site_id: b.site_id, p_study_id: b.study_id, p_query_number: b.query_number, p_description: b.description, p_raised_by_name: b.raised_by_name,
    p_assigned_to_name: b.assigned_to_name, p_priority: b.priority, p_due_date: b.due_date, p_document_id: b.document_id,
  });
  if (error) throw isfDbError(error);
  return Response.json({ query_id: data }, { status: 201 });
});
