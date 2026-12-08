import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { idParam } from "@/lib/api/db";
import { conflict, handle, invalidRequest, parseBody } from "@/lib/api/http";
import { site360DbError } from "@/lib/api/site360";
import { loadVersion, safeFile, worksheetMeta, worksheetTarget } from "@/lib/api/sourceDocs";
import { buildWorksheets } from "@/lib/site360/sourceDocPdf";
import { isScheduleOnly, parseContent } from "@/lib/site360/sourceDocs";
import { isfDbError, isfStoreReceipt } from "@/app/api/v1/isf/_lib/isf";

// Part 68b: file an approved version's worksheets into the study's ISF, one record per visit, in the placeholder
// "Site Level Source Data Worksheet" (ISF 13.03.03). The ISF does the filing (its rights, training check and audit
// trail apply, Part 53b pattern). When this visit was filed before from an earlier version, the new worksheet becomes
// a new version of that ISF record. Each filing is logged (visit_plan_isf_filings, checked against the stored hash).
export const maxDuration = 120;

const schema = z.object({ visit_keys: z.array(z.string().min(1).max(40)).min(1).max(40).optional() }).strict();

export const POST = handle(async (req: Request, { params }: { params: Promise<{ versionId: string }> }) => {
  const ctx = await requireUser(req);
  const v = await loadVersion(ctx, idParam((await params).versionId));
  const body = await parseBody(req, schema);
  if (v.status !== "approved") throw conflict("Only approved source documents can be filed in the ISF");
  const content = parseContent(v.content).content;
  // Part 69b: a schedule-only version has no worksheets; visits without assessments (follow-up calls) are skipped.
  if (isScheduleOnly(content)) throw invalidRequest("This version has no assessments, so there are no worksheets to file");
  const keys = body.visit_keys ?? content.visits.filter((x) => x.assessments.length > 0).map((x) => x.key);
  const visits = content.visits.filter((x) => keys.includes(x.key));
  if (visits.length !== new Set(keys).size) throw invalidRequest("A visit is not in this version");

  const t = await worksheetTarget(ctx, v.site_id, v.study_id);
  if (!t.index || !t.item) throw invalidRequest(t.reason ?? "There is no ISF to file into.");
  const meta = await worksheetMeta(ctx, v);

  // Earlier filings of the same plan, newest first, so a visit's next worksheet becomes a new version of its record.
  const { data: earlier, error: eErr } = await ctx.db.from("visit_plan_isf_filings").select("visit_key, isf_record_id, version_id, filed_at")
    .eq("site_id", v.site_id).eq("study_id", v.study_id).order("filed_at", { ascending: false });
  if (eErr) throw site360DbError(eErr);

  const results: { visit_key: string; code: string; record_id: string; version_no: number | null; already: boolean }[] = [];
  for (const visit of visits) {
    const prev = (earlier ?? []).find((f) => f.visit_key === visit.key);
    if (prev?.version_id === v.id) { results.push({ visit_key: visit.key, code: visit.code, record_id: prev.isf_record_id, version_no: null, already: true }); continue; }
    const bytes = Buffer.from(await buildWorksheets(content, meta, [visit.key]));
    const fileName = `source-document_${safeFile(meta.studyCode)}_${safeFile(visit.code)}_v${v.version_no}.pdf`;
    const receipt = await isfStoreReceipt(ctx, { orgId: t.index.org_id, siteId: v.site_id, studyId: v.study_id, bytes, fileName, mime: "application/pdf" });
    let recordId: string;
    let versionNo: number | null = 1;
    if (prev) {
      const { data, error } = await ctx.db.rpc("isf_add_version", { p_doc: prev.isf_record_id, p_receipt: receipt.receiptId,
        p_note: `Source documents version ${v.version_no} approved ${v.approved_at?.slice(0, 10)} by ${v.approved_by_email}. SHA-256 ${receipt.hash}.` });
      if (error) throw isfDbError(error);
      recordId = prev.isf_record_id; versionNo = data as number;
    } else {
      const { data, error } = await ctx.db.rpc("isf_add_record", {
        p_item: t.item.id, p_receipt: receipt.receiptId, p_title: `Source document: ${visit.code} ${visit.name}`.slice(0, 300),
        p_record_label: visit.code, p_received_date: null, p_effective_date: v.approved_at?.slice(0, 10) ?? null, p_expiry_date: null,
        p_paper_location: "", p_note: `Site360 source documents version ${v.version_no}, approved by the PI (${v.approved_by_email}). SHA-256 ${receipt.hash}.`,
        p_ai_override_reason: null,
      });
      if (error) throw isfDbError(error);
      recordId = data as string;
    }
    const log = await ctx.db.rpc("site360_vp_log_filing", { p_version: v.id, p_visit_key: visit.key, p_record: recordId, p_sha256: receipt.hash });
    if (log.error) throw site360DbError(log.error);
    results.push({ visit_key: visit.key, code: visit.code, record_id: recordId, version_no: versionNo, already: false });
  }
  return Response.json({ filed: results }, { status: 201 });
});
