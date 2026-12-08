import { randomUUID } from "node:crypto";
import { z } from "zod";
import { idParam } from "@/lib/api/db";
import { forbidden, handle, notFound, parseBody } from "@/lib/api/http";
import { watermarkPdf } from "@/lib/api/inspect";
import { serviceClient } from "@/lib/api/service";
import { ISF_BUCKET, logVisit, requireVisitor, scopedRecord, watermarkSession } from "../../../../_lib/inspect";

const LINK_SECONDS = 60;
const schema = z.object({ purpose: z.enum(["view", "download"]), version_no: z.number().int().positive().optional() }).strict();

// A short-lived link to an in-scope record's file (ISF-D32). Viewing is always allowed. Downloading follows the link's
// mode: view only refuses; watermark serves a stamped copy of a PDF (other types can't be downloaded); original serves
// the stored file. Every download is logged and written to the ISF audit trail. Earlier versions only when included.
export const POST = handle(async (req: Request, { params }: { params: Promise<{ recordId: string }> }) => {
  const s = await requireVisitor(req);
  const r = await scopedRecord(s, idParam((await params).recordId));
  const { purpose, version_no } = await parseBody(req, schema);
  const db = serviceClient();

  let file = { path: r.file_path, name: r.filed_name || r.file_name };
  if (version_no && version_no !== r.version_no) {
    if (!s.include_versions) throw notFound();
    const { data: v } = await db.from("isf_document_versions").select("file_path, filed_name, file_name").eq("document_id", r.id).eq("version_no", version_no).maybeSingle();
    if (!v) throw notFound("That version does not exist");
    file = { path: v.file_path, name: v.filed_name || v.file_name };
  }
  if (!file.path) throw notFound("This record has no file");
  const isPdf = /\.pdf$/i.test(file.name ?? "") || /\.pdf$/i.test(file.path);

  if (purpose === "view") {
    const { data: signed } = await db.storage.from(ISF_BUCKET).createSignedUrl(file.path, LINK_SECONDS);
    if (!signed) throw notFound("The file could not be found in storage");
    return Response.json({ url: signed.signedUrl, expires_in: LINK_SECONDS, is_pdf: isPdf, file_name: file.name });
  }

  if (s.download_mode === "view_only") throw forbidden("Downloads are not enabled for this link");
  const name = file.name || `${r.title}.${isPdf ? "pdf" : "bin"}`;
  if (s.download_mode === "watermark") {
    if (!isPdf) throw forbidden("Only PDF records can be downloaded with this link (with a watermark)");
    const { data: blob } = await db.storage.from(ISF_BUCKET).download(file.path);
    if (!blob) throw notFound("The file could not be found in storage");
    const stamped = await watermarkPdf(new Uint8Array(await blob.arrayBuffer()), watermarkSession(s), new Date());
    if (!stamped) throw forbidden("This PDF can't be watermarked, so it can't be downloaded with this link");
    const tmp = `inspection/isf/${s.id}/${randomUUID()}.pdf`;
    const up = await db.storage.from("exports").upload(tmp, stamped, { contentType: "application/pdf" });
    if (up.error) throw new Error(`Watermarked copy could not be stored: ${up.error.message}`);
    const { data: signed } = await db.storage.from("exports").createSignedUrl(tmp, LINK_SECONDS, { download: name.replace(/\.pdf$/i, "") + " (inspection copy).pdf" });
    if (!signed) throw new Error("Could not sign the watermarked copy");
    await logVisit(s, "download", r.id, { version_no: version_no ?? r.version_no, mode: "watermarked copy" });
    return Response.json({ url: signed.signedUrl, expires_in: LINK_SECONDS, watermarked: true });
  }
  const { data: signed } = await db.storage.from(ISF_BUCKET).createSignedUrl(file.path, LINK_SECONDS, { download: name });
  if (!signed) throw notFound("The file could not be found in storage");
  await logVisit(s, "download", r.id, { version_no: version_no ?? r.version_no, mode: "original" });
  return Response.json({ url: signed.signedUrl, expires_in: LINK_SECONDS, watermarked: false });
});
