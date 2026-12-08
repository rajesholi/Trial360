import { z } from "zod";
import { requirePermission, requireUser } from "@/lib/api/auth";
import { dbError, insertRow, reason } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";

// Organisation document types (Part 26, RM-07): the organisation's own names, each mapped to one record type.
export const GET = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  let q = ctx.db.from("org_document_types").select("id, name, artifact_num, description, status, row_version, created_at").eq("org_id", ctx.orgId);
  if (new URL(req.url).searchParams.get("status") !== "all") q = q.eq("status", "active");
  const { data, error } = await q.order("name");
  if (error) throw dbError(error);
  return Response.json({ data });
});

const createSchema = z.object({
  name: z.string().trim().min(2).max(200),
  artifact_num: z.string().regex(/^[0-9]{2}(\.[0-9]{2}){0,2}$/, "Use an artifact number such as 05.02.04"),
  description: z.string().trim().max(1000).nullish(),
  change_reason: reason,
}).strict();

export const POST = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "invite_users");
  const body = await parseBody(req, createSchema);
  const row = await insertRow(ctx, "org_document_types", { ...body, description: body.description || null });
  return Response.json(row, { status: 201 });
});
