import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { handle, invalidRequest, notFound, parseBody } from "@/lib/api/http";
import { serviceClient } from "@/lib/api/service";
import { isfDbError, isfStoreReceipt, uuid } from "../_lib/isf";

export const maxDuration = 120;

const BUCKET = "isf-documents";

const schema = z.object({
  site_id: uuid,
  study_id: uuid,
  staging_path: z.string().min(1).max(500),
  file_name: z.string().trim().min(1).max(255),
}).strict();

// Step 2 of an ISF upload (docs/isf/plan.md ISF-D09). The browser has put the file in <site>/staging/<user>/...; the
// server reads it, computes SHA-256, stores those exact bytes at <site>/<study>/records/<receipt>/<sha256>.<ext>,
// removes the staging copy and returns a single-use receipt for isf_add_record / isf_add_version. Also reports
// earlier versions in this ISF with the same content (duplicate check), which the user may still choose to file.
export const POST = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const body = await parseBody(req, schema);

  // The caller must see this study's ISF (RLS).
  const { data: index, error } = await ctx.db.from("isf_indexes").select("org_id").eq("site_id", body.site_id).eq("study_id", body.study_id).maybeSingle();
  if (error) throw isfDbError(error);
  if (!index) throw notFound("This study's ISF has not been started");

  const prefix = `${body.site_id}/staging/${ctx.user.id}/`;
  if (!body.staging_path.startsWith(prefix) || body.staging_path.includes("..")) throw invalidRequest("Upload the file to your own staging folder first");

  const svc = serviceClient();
  const storage = svc.storage.from(BUCKET);
  const { data: blob, error: dlErr } = await storage.download(body.staging_path);
  if (dlErr || !blob) throw invalidRequest("The uploaded file was not found. Upload it again.");
  const bytes = Buffer.from(await blob.arrayBuffer());
  await storage.remove([body.staging_path]);
  const r = await isfStoreReceipt(ctx, { orgId: index.org_id, siteId: body.site_id, studyId: body.study_id, bytes, fileName: body.file_name, mime: blob.type || "application/octet-stream" });

  return Response.json({ receipt_id: r.receiptId, file_hash: r.hash, file_size: r.size, duplicates: r.duplicates }, { status: 201 });
});
