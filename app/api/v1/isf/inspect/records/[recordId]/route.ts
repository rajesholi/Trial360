import { idParam } from "@/lib/api/db";
import { handle } from "@/lib/api/http";
import { serviceClient } from "@/lib/api/service";
import { logVisit, requireVisitor, scopedRecord } from "../../../_lib/inspect";

// One in-scope record for the visitor, with its version history when the link includes it. Logged as a view.
export const POST = handle(async (req: Request, { params }: { params: Promise<{ recordId: string }> }) => {
  const s = await requireVisitor(req);
  const r = await scopedRecord(s, idParam((await params).recordId));
  let versions: unknown[] = [];
  if (s.include_versions) {
    const { data, error } = await serviceClient().rpc("isf_inspection_versions", { p_session: s.id, p_record: r.id });
    if (error) throw new Error(`Versions could not be read: ${error.message}`);
    versions = ((data ?? []) as { version_no: number; filed_name: string | null; file_name: string | null; file_hash: string | null; file_size: number | null; uploaded_by_email: string | null; created_at: string; note: string | null }[])
      .map((v) => ({ version_no: v.version_no, filed_name: v.filed_name, file_name: v.file_name, file_hash: v.file_hash, file_size: v.file_size, uploaded_by_email: v.uploaded_by_email, created_at: v.created_at, note: v.note }));
    await logVisit(s, "versions_view", r.id);
  }
  await logVisit(s, "view", r.id);
  return Response.json({
    record: {
      id: r.id, subartifact_code: r.subartifact_code, title: r.title, record_label: r.record_label, status: r.status, version_no: r.version_no,
      filed_name: r.filed_name, file_name: r.file_name, file_hash: r.file_hash, file_size: r.file_size, has_file: !!r.file_path,
      received_date: r.received_date, effective_date: r.effective_date, expiry_date: r.expiry_date,
      uploaded_by_email: r.uploaded_by_email, created_at: r.created_at, approved_by_email: r.approved_by_email, approved_at: r.approved_at,
    },
    versions,
  });
});
