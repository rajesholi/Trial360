import { z } from "zod";
import { requirePermission, requireUser } from "@/lib/api/auth";
import { loadStudy } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";
import { VAULT_TYPES, addVaultDocument, listVault } from "@/lib/api/trinity";

type P = { params: Promise<{ studyId: string }> };

// Study Vault (Part 42b): reference copies Trinity reads (protocol, plans). They are not TMF records.
export const GET = handle(async (req: Request, { params }: P) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "view_document");
  const study = await loadStudy(ctx, (await params).studyId);
  return Response.json({ data: await listVault(ctx, study) });
});

const schema = z.object({
  file_path: z.string().min(1).max(500),
  file_name: z.string().trim().min(1).max(300),
  file_type: z.string().max(200).nullish(),
  file_hash: z.string().regex(/^[0-9a-f]{64}$/, "file_hash must be a lowercase SHA-256 hex digest"),
  document_type: z.enum(VAULT_TYPES),
  custom_name: z.string().trim().max(300).nullish(),
});

export const POST = handle(async (req: Request, { params }: P) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "upload_document");
  const study = await loadStudy(ctx, (await params).studyId);
  const body = await parseBody(req, schema);
  return Response.json(await addVaultDocument(ctx, study, body), { status: 201 });
});
