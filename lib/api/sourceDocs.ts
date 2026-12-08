// Part 68 (docs/part68-plan.md): server helpers for the Site360 source document builder. Reads run as the user (RLS);
// every write goes through the site360_vp_* database functions; ISF filing goes through the ISF's own helper and
// functions (Part 53b pattern).
import type { RequestContext } from "./auth";
import { invalidRequest, notFound } from "./http";
import { site360DbError } from "./site360";
import { isfDbError } from "@/app/api/v1/isf/_lib/isf";
import type { Content } from "@/lib/site360/sourceDocs";
import type { WorksheetMeta } from "@/lib/site360/sourceDocPdf";

export const SOURCE_DOC_WRITERS = ["Site Coordinator", "Investigator", "Regulatory", "System Administrator"];
/** ISF placeholders (CDISC ISF RM v1.0). */
export const WORKSHEET_PLACEHOLDER = "ISF_13.03.03-05"; // Site Level Source Data Worksheet
export const PROTOCOL_PLACEHOLDERS = ["ISF_02.04.01-01", "ISF_02.04.02-01", "ISF_02.04.04-01"]; // Protocol, Amendment, Synopsis
export const CRF_PLACEHOLDERS = ["ISF_01.05.16-02", "ISF_01.05.16-01"]; // Sample CRF, CRF summary of pages
export const APPROVAL_MEANING = "I approve these source documents for use at this site and confirm they match the protocol.";

export type VersionRow = {
  id: string; plan_id: string; org_id: string; site_id: string; study_id: string; version_no: number; status: "draft" | "approved" | "retired" | "discarded";
  protocol_label: string | null; protocol_record_id: string | null; crf_record_id: string | null; content: Content; row_version: number; ai_draft_id: string | null;
  created_by_email: string | null; created_at: string; updated_by_email: string | null; updated_at: string;
  approved_by_email: string | null; approved_at: string | null; retired_at: string | null; discarded_at: string | null; discard_reason: string | null;
};
export const VERSION_COLUMNS = "id, plan_id, org_id, site_id, study_id, version_no, status, protocol_label, protocol_record_id, crf_record_id, content, row_version, ai_draft_id, created_by_email, created_at, updated_by_email, updated_at, approved_by_email, approved_at, retired_at, discarded_at, discard_reason";

export async function loadVersion(ctx: RequestContext, versionId: string): Promise<VersionRow> {
  const { data, error } = await ctx.db.from("visit_plan_versions").select(VERSION_COLUMNS).eq("id", versionId).maybeSingle();
  if (error) throw site360DbError(error);
  if (!data) throw notFound("Source documents version not found");
  return data as unknown as VersionRow;
}

/** The caller's site for a study (the site organisation's site linked to the study), or null. */
export async function siteForStudy(ctx: RequestContext, studyId: string) {
  const { data, error } = await ctx.db.from("site_studies").select("site_id, sites!inner(id, org_id, site_name, site_code, pi_name)")
    .eq("study_id", studyId).eq("sites.org_id", ctx.orgId).limit(1).maybeSingle();
  if (error) throw site360DbError(error);
  const s = data?.sites as unknown as { id: string; site_name: string | null; site_code: string | null; pi_name: string | null } | undefined;
  return s ? { id: s.id, name: s.site_name ?? "Site", code: s.site_code, pi: s.pi_name } : null;
}

export async function worksheetMeta(ctx: RequestContext, v: VersionRow): Promise<WorksheetMeta> {
  const [{ data: study }, { data: site }] = await Promise.all([
    ctx.db.from("studies").select("study_id, protocol, sponsor").eq("id", v.study_id).maybeSingle(),
    ctx.db.from("sites").select("site_name, site_code, pi_name").eq("id", v.site_id).maybeSingle(),
  ]);
  return {
    studyCode: study?.study_id ?? "Study", protocol: study?.protocol ?? null, sponsor: study?.sponsor ?? null,
    siteName: site?.site_name ?? "Site", siteCode: site?.site_code ?? null, piName: site?.pi_name ?? null,
    versionNo: v.version_no, status: v.status, approvedAt: v.approved_at, approvedBy: v.approved_by_email, protocolLabel: v.protocol_label,
    generatedAt: new Date().toISOString(),
  };
}

/** The study's ISF at this site and its Applicable "Site Level Source Data Worksheet" placeholder. */
export async function worksheetTarget(ctx: RequestContext, siteId: string, studyId: string) {
  const { data: index, error } = await ctx.db.from("isf_indexes").select("id, org_id, site_id, study_id").eq("site_id", siteId).eq("study_id", studyId).maybeSingle();
  if (error) throw isfDbError(error);
  if (!index) return { index: null, item: null, reason: "This study's ISF has not been started at this site. Start it in the ISF first." };
  const { data: item, error: iErr } = await ctx.db.from("isf_index_items").select("id, subartifact_code, applicability")
    .eq("index_id", index.id).eq("subartifact_code", WORKSHEET_PLACEHOLDER).maybeSingle();
  if (iErr) throw isfDbError(iErr);
  if (!item || item.applicability === "Not Applicable") {
    return { index, item: null, reason: "The ISF placeholder Site Level Source Data Worksheet (ISF 13.03.03) is not Applicable in this study's ISF Index." };
  }
  return { index, item, reason: null };
}

/** ISF records the user can pick as the protocol or the sample CRF (newest first). */
export async function isfSourceRecords(ctx: RequestContext, siteId: string, studyId: string) {
  const { data, error } = await ctx.db.from("isf_documents").select("id, title, subartifact_code, status, version_no, file_name, effective_date, updated_at")
    .eq("site_id", siteId).eq("study_id", studyId).in("subartifact_code", [...PROTOCOL_PLACEHOLDERS, ...CRF_PLACEHOLDERS])
    .is("archived_at", null).order("updated_at", { ascending: false }).limit(100);
  if (error) throw isfDbError(error);
  const rows = (data ?? []) as { id: string; title: string; subartifact_code: string; status: string; version_no: number | null; file_name: string | null; effective_date: string | null }[];
  return {
    protocols: rows.filter((r) => PROTOCOL_PLACEHOLDERS.includes(r.subartifact_code)),
    crfs: rows.filter((r) => CRF_PLACEHOLDERS.includes(r.subartifact_code)),
  };
}

/** Throws when a record id given for the protocol or CRF is not one of this study's ISF records at this site. */
export async function checkSourceRecord(ctx: RequestContext, id: string | null | undefined, siteId: string, studyId: string, kind: "protocol" | "crf") {
  if (!id) return;
  const { data } = await ctx.db.from("isf_documents").select("id, site_id, study_id, subartifact_code").eq("id", id).maybeSingle();
  const allowed = kind === "protocol" ? PROTOCOL_PLACEHOLDERS : CRF_PLACEHOLDERS;
  if (!data || data.site_id !== siteId || data.study_id !== studyId || !allowed.includes(data.subartifact_code)) {
    throw invalidRequest(kind === "protocol" ? "Choose the protocol from this study's ISF" : "Choose the sample CRF from this study's ISF");
  }
}

export const safeFile = (s: string) => s.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "file";
