import type { RequestContext } from "@/lib/api/auth";
import { handle } from "@/lib/api/http";
import { serviceClient } from "@/lib/api/service";
import { buildTree, loadRm, type IndexItem } from "../../_lib/isf";
import { logVisit, requireVisitor, type InspectionRecord } from "../../_lib/inspect";

// The ISF Index as the visitor sees it (ISF-D30): every placeholder in the link's zones/sections with its state,
// Not Applicable rationale and approver, plus the records in scope. Placeholders of restricted sections are listed;
// their records only when the PI included the section (the scope functions decide).
export const POST = handle(async (req: Request) => {
  const s = await requireVisitor(req);
  const db = serviceClient();
  const [{ data: index }, items, records] = await Promise.all([
    db.from("isf_indexes").select("rm_version").eq("id", s.index_id).single(),
    db.rpc("isf_inspection_index", { p_session: s.id }),
    db.rpc("isf_inspection_records", { p_session: s.id }),
  ]);
  if (items.error) throw new Error(`ISF Index could not be read: ${items.error.message}`);
  if (records.error) throw new Error(`Records could not be read: ${records.error.message}`);
  // Reference model data is public reference data; read with the service client (the visitor has no user session).
  const rm = await loadRm({ db } as unknown as RequestContext, index?.rm_version ?? "1.0-provisional");
  const tree = buildTree(rm, (items.data ?? []) as IndexItem[]);
  // Keep only zones/sections that have placeholders in this link's scope.
  const zones = tree.zones
    .map((z) => ({ ...z, sections: z.sections.filter((x) => x.artifacts.some((a) => a.items.length)) }))
    .filter((z) => z.sections.length);
  const { data: restricted } = await db.from("isf_restricted_sections").select("section_code").eq("index_id", s.index_id).eq("is_active", true);
  await logVisit(s, "index_view", null);
  return Response.json({
    zones,
    restricted_sections: (restricted ?? []).map((r) => r.section_code).filter((c) => !s.include_restricted.includes(c)),
    records: ((records.data ?? []) as InspectionRecord[]).map((r) => ({
      id: r.id, index_item_id: r.index_item_id, subartifact_code: r.subartifact_code, title: r.title, record_label: r.record_label,
      status: r.status, version_no: r.version_no, filed_name: r.filed_name, file_name: r.file_name, has_file: !!r.file_path,
      received_date: r.received_date, effective_date: r.effective_date, expiry_date: r.expiry_date,
      approved_by_email: r.approved_by_email, approved_at: r.approved_at, created_at: r.created_at, extra: s.extra_record_ids.includes(r.id),
    })),
  });
});
