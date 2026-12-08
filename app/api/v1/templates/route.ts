import { z } from "zod";
import { requirePermission, requireUser } from "@/lib/api/auth";
import { dbError, insertRow, reason } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";
import { TEMPLATE_EXT, verifyTemplateFile, type Template } from "@/lib/api/templates";

// Document Template Center (Part 23, STG-06): the organisation's templates per TMF artifact.
export const GET = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const url = new URL(req.url);
  let q = ctx.db.from("document_templates").select("*").eq("org_id", ctx.orgId);
  if (url.searchParams.get("status") !== "all") q = q.eq("status", "active");
  const artifact = url.searchParams.get("artifact");
  if (artifact) q = q.eq("artifact_num", artifact);
  const { data, error } = await q.order("artifact_num").order("name");
  if (error) throw dbError(error);
  return Response.json({ data });
});

const createSchema = z.object({
  artifact_num: z.string().regex(/^[0-9]{2}(\.[0-9]{2}){0,2}$/, "Use an artifact number such as 05.02.04"),
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(1000).nullish(),
  version_label: z.string().trim().max(50).nullish(),
  file_path: z.string().min(1).max(500),
  file_name: z.string().trim().min(1).max(300).regex(TEMPLATE_EXT, "Templates must be PDF, Word (.docx), Excel (.xlsx) or PowerPoint (.pptx) files"),
  file_type: z.string().max(200).nullish(),
  file_size_bytes: z.number().int().nonnegative(),
  file_hash: z.string().regex(/^[0-9a-f]{64}$/, "file_hash must be a lowercase SHA-256 hex digest"),
  change_reason: reason,
});

// Adds a template whose file the browser stored at <org>/templates/<sha256>.<ext> (re-hashed here first).
export const POST = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "invite_users");
  const body = await parseBody(req, createSchema);
  await verifyTemplateFile(ctx, body.file_path, body.file_hash);
  const row = await insertRow<Template>(ctx, "document_templates", { ...body, description: body.description || null, version_label: body.version_label || null });
  return Response.json(row, { status: 201 });
});
