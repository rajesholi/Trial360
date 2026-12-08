import { z } from "zod";
import { ALLOWED_EXT, MAX_BYTES, ingestStudy, requireApiKey } from "@/lib/api/apikey";
import { handle, invalidRequest, parseBody } from "@/lib/api/http";
import { serviceClient } from "@/lib/api/service";

const schema = z.object({
  study_code: z.string().trim().min(1).max(100),
  file_name: z.string().trim().min(1).max(300).regex(ALLOWED_EXT, "File type not accepted (PDF, Office, text, CSV or image files)"),
  file_size_bytes: z.number().int().positive().max(MAX_BYTES, "Files are limited to 30 MB"),
  file_hash: z.string().regex(/^[0-9a-f]{64}$/, "file_hash must be the lowercase SHA-256 hex digest of the file"),
}).strict();

// Step 1 of ingestion (Part 26, MIG-10): a signed upload URL for <org>/<study>/<sha256>.<ext>. The caller uploads the
// file there, then registers it with POST /api/v1/ingest/documents. Authenticated by the X-API-Key header.
export const POST = handle(async (req: Request) => {
  const key = await requireApiKey(req);
  const body = await parseBody(req, schema);
  const study = await ingestStudy(key, body.study_code);
  const ext = body.file_name.split(".").pop()!.toLowerCase();
  const path = `${study.org_id}/${study.study_id}/${body.file_hash}.${ext}`;
  const { data, error } = await serviceClient().storage.from("Documents").createSignedUploadUrl(path);
  if (error) {
    if (/exists/i.test(error.message)) return Response.json({ file_path: path, already_stored: true });
    throw invalidRequest(`Could not prepare the upload: ${error.message}`);
  }
  return Response.json({ file_path: path, upload_url: data.signedUrl, token: data.token, already_stored: false }, { status: 201 });
});
