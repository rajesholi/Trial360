import { requirePermission, requireUser } from "@/lib/api/auth";
import { dbError, idParam } from "@/lib/api/db";
import { handle, notFound } from "@/lib/api/http";
import { inBackground } from "@/lib/api/background";
import { DERIVE_FIELDS, deriveDocument } from "@/lib/api/renditions";
import { serviceClient } from "@/lib/api/service";

// Derived files of a document (Part 23, DI-04): PDF renditions and OCR text, each tied to the file it was made from.
export const GET = handle(async (req: Request, { params }: { params: Promise<{ documentId: string }> }) => {
  const ctx = await requireUser(req);
  const id = idParam((await params).documentId);
  const { data: doc, error } = await ctx.db.from("documents").select("id, file_hash").eq("id", id).maybeSingle();
  if (error) throw dbError(error);
  if (!doc) throw notFound();
  const { data, error: rErr } = await ctx.db.from("document_renditions")
    .select("id, kind, status, source_hash, file_size_bytes, pages, generator, detail, created_at, conformance, validation")
    .eq("document_id", id).order("created_at", { ascending: false });
  if (rErr) throw dbError(rErr);
  return Response.json({ data: (data ?? []).map((r) => ({ ...r, current: r.source_hash === doc.file_hash })) });
});

// Re-runs the derived files of the current file (e.g. after switching OCR on). Runs after the response.
export const POST = handle(async (req: Request, { params }: { params: Promise<{ documentId: string }> }) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "upload_document");
  const id = idParam((await params).documentId);
  const { data: visible, error } = await ctx.db.from("documents").select("id").eq("id", id).is("deleted_at", null).maybeSingle();
  if (error) throw dbError(error);
  if (!visible) throw notFound();
  const { data: doc } = await serviceClient().from("documents").select(DERIVE_FIELDS).eq("id", id).single();
  if (!doc?.file_path) throw notFound("This record has no file");
  await inBackground(async () => { await deriveDocument(doc, true).catch(() => undefined); });
  return Response.json({ status: "started" }, { status: 202 });
});
