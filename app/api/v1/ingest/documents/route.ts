import { z } from "zod";
import { ALLOWED_EXT, ingestStudy, requireApiKey, writeError } from "@/lib/api/apikey";
import { isoDate } from "@/lib/api/db";
import { hashStoredFile } from "@/lib/api/files";
import { handle, invalidRequest, parseBody } from "@/lib/api/http";
import { classifyOnReceipt } from "@/lib/api/ai";
import { inBackground } from "@/lib/api/background";
import { serviceClient } from "@/lib/api/service";

export const maxDuration = 300;

const schema = z.object({
  study_code: z.string().trim().min(1).max(100),
  file_path: z.string().min(1).max(500),
  file_name: z.string().trim().min(1).max(300).regex(ALLOWED_EXT, "File type not accepted"),
  file_type: z.string().max(200).nullish(),
  file_hash: z.string().regex(/^[0-9a-f]{64}$/),
  file_size_bytes: z.number().int().nonnegative().nullish(),
  source_system: z.string().trim().max(100).nullish(),
  external_id: z.string().trim().max(200).nullish(),
  // Suggestions for the people who index the item; nothing is filed automatically.
  artifact_num: z.string().regex(/^[0-9]{2}(\.[0-9]{2}){0,2}$/).nullish(),
  title: z.string().trim().max(300).nullish(),
  version_label: z.string().trim().max(50).nullish(),
  effective_date: isoDate.nullish(),
  notes: z.string().trim().max(4000).nullish(),
}).strict();

const RESULT = "id, status, verification_status, duplicate_status, duplicate_reason, filed_document_id, rejected_reason, created_at";

// Step 2 of ingestion (Part 26, MIG-10): registers a stored file as a Document Intake item, exactly like an upload:
// the server re-hashes the stored bytes and runs the duplicate checks; study staff index and file it. Audited.
export const POST = handle(async (req: Request) => {
  const key = await requireApiKey(req);
  const body = await parseBody(req, schema);
  const study = await ingestStudy(key, body.study_code);
  const prefix = `${study.org_id}/${study.study_id}/${body.file_hash}.`;
  if (!body.file_path.startsWith(prefix) || body.file_path.slice(prefix.length).includes("/")) {
    throw invalidRequest("file_path must be the path returned by POST /api/v1/ingest/uploads");
  }
  const stored = await hashStoredFile(body.file_path);
  if (!stored) throw invalidRequest("The file was not found in storage; upload it to the URL from /ingest/uploads first");
  if (stored !== body.file_hash) throw invalidRequest("The stored file does not match file_hash; upload it again");

  const svc = serviceClient();
  const { data: item, error } = await svc.from("intake_items").insert([{
    org_id: study.org_id, study_id: study.id, file_path: body.file_path, file_name: body.file_name, file_type: body.file_type ?? null,
    file_size_bytes: body.file_size_bytes ?? null, file_hash: body.file_hash, verification_status: "verified", source: "api", api_key_id: key.keyId,
    source_system: body.source_system || null, external_id: body.external_id || null, artifact_num: body.artifact_num ?? null,
    title: body.title || null, version_label: body.version_label || null, effective_date: body.effective_date ?? null, notes: body.notes || null,
  }]).select(RESULT).single();
  if (error) throw writeError(error);

  const { error: aErr } = await svc.from("audit_trail").insert([{
    user_id: null, user_email: `api-key:${key.name}`, org_id: study.org_id, action: "Document received via API", study_id: study.study_id,
    field_changed: `intake_items:${item.id}`,
    new_value: `${body.file_name}${body.source_system ? ` from ${body.source_system}` : ""}${body.external_id ? ` (${body.external_id})` : ""}`,
  }]);
  if (aErr) throw new Error(`Audit write failed: ${aErr.message}`);
  // Fix 1: suggest a record type after the response (when the AI switch is on); never fails the call.
  await inBackground(() => classifyOnReceipt([item.id], "api"));
  return Response.json(item, { status: 201 });
});
