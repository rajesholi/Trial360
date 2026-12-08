// ISF Phase 6c (docs/isf/phase6c-plan.md): inspector and monitor links. ISF-only helpers. Visitors have no account:
// every visitor call sends the link token and access code in headers, checked by isf_inspection_auth() in the database.
// Reads then go through the security-definer scope functions (the authorisation boundary). The service role is used
// ONLY to call those functions and to sign storage links for records they returned. Shared helpers are only called.
import { ApiError, notFound, unauthenticated } from "@/lib/api/http";
import { CODE_HEADER, TOKEN_HEADER, normaliseCode, sha256 } from "@/lib/api/inspect";
import { serviceClient } from "@/lib/api/service";
import { escapeHtml } from "@/lib/email";

export { CODE_HEADER, TOKEN_HEADER };
export const ISF_BUCKET = "isf-documents";

export type IsfInspection = {
  id: string; index_id: string; org_id: string; site_id: string; study_id: string;
  visitor_name: string; visitor_email: string | null; visitor_org: string; visitor_type: "Monitor" | "Auditor" | "Regulatory inspector";
  purpose: string; starts_at: string; ends_at: string; scope_codes: string[]; include_under_review: boolean; include_versions: boolean;
  include_audit: boolean; include_restricted: string[]; download_mode: "view_only" | "watermark" | "original";
  extra_record_ids: string[]; ended_at: string | null; locked_at: string | null;
};

export type InspectionRecord = {
  id: string; index_item_id: string | null; subartifact_code: string | null; title: string; record_label: string | null; status: string;
  version_no: number | null; filed_name: string | null; file_name: string | null; file_path: string | null; file_hash: string | null;
  file_size: number | null; received_date: string | null; effective_date: string | null; expiry_date: string | null;
  approved_by_email: string | null; approved_at: string | null; created_at: string; uploaded_by_email: string | null;
};

/** Checks the visitor's link token and access code on every call; `login` also records a login. */
export async function requireVisitor(req: Request, login = false): Promise<IsfInspection> {
  const token = req.headers.get(TOKEN_HEADER)?.trim();
  const code = req.headers.get(CODE_HEADER)?.trim();
  if (!token || !code || token.length > 200 || code.length > 40) throw unauthenticated("Open the link the site sent you and enter your access code");
  const { data, error } = await serviceClient().rpc("isf_inspection_auth", { p_token_hash: sha256(token), p_code_hash: sha256(normaliseCode(code)), p_login: login });
  if (error) throw new Error(`Inspection check failed: ${error.message}`);
  const result = data as { session?: IsfInspection; error?: string };
  // isf_inspection_auth explains refusals in words written for the visitor.
  if (!result?.session) throw new ApiError("unauthenticated", result?.error ?? "This link is not valid");
  return result.session;
}

export async function logVisit(s: IsfInspection, kind: string, recordId: string | null, detail: Record<string, unknown> = {}) {
  const { error } = await serviceClient().rpc("isf_inspection_log", { p_session: s.id, p_kind: kind, p_record: recordId, p_detail: detail });
  if (error) throw new Error(`Inspection activity log failed: ${error.message}`);
}

/** A record in the link's scope, or 404 (out of scope looks the same as missing). */
export async function scopedRecord(s: IsfInspection, recordId: string): Promise<InspectionRecord> {
  const { data, error } = await serviceClient().rpc("isf_inspection_record", { p_session: s.id, p_record: recordId });
  if (error) throw new Error(`Inspection scope check failed: ${error.message}`);
  if (!data || !(data as InspectionRecord).id) throw notFound();
  return data as InspectionRecord;
}

/** What the visitor may know about their own link. */
export function visitorView(s: IsfInspection) {
  return {
    id: s.id, visitor_name: s.visitor_name, visitor_org: s.visitor_org, visitor_type: s.visitor_type, purpose: s.purpose,
    starts_at: s.starts_at, ends_at: s.ends_at, scope_codes: s.scope_codes, include_under_review: s.include_under_review,
    include_versions: s.include_versions, include_audit: s.include_audit, download_mode: s.download_mode,
    restricted_included: s.include_restricted,
  };
}

/** The adapter the shared watermark helper expects (it stamps name, organisation, time and session id). */
export const watermarkSession = (s: IsfInspection) =>
  ({ id: s.id, inspector_name: s.visitor_name, inspector_org: s.visitor_org }) as unknown as Parameters<typeof import("@/lib/api/inspect").watermarkPdf>[1];

export type LinkState = "scheduled" | "active" | "expired" | "locked" | "ended";
export const linkState = (s: { ended_at: string | null; locked_at: string | null; starts_at: string; ends_at: string }): LinkState =>
  s.ended_at ? "ended" : s.locked_at ? "locked" : Date.parse(s.ends_at) <= Date.now() ? "expired" : Date.parse(s.starts_at) > Date.now() ? "scheduled" : "active";

/** The link email (house design). It carries the link only: the access code is given separately (ISF-D34). */
export function linkEmail(f: { visitorName: string; siteName: string; studyCode: string; senderName: string; link: string; endsAt: string; type: string }) {
  const ends = new Date(f.endsAt).toUTCString().replace(/:\d\d GMT$/, " UTC");
  const subject = `ISF access for ${f.studyCode} at ${f.siteName}`;
  const html = `<div style="font-family:'Reddit Sans',Arial,sans-serif;background:#FBF8F5;padding:24px 12px">
  <div style="max-width:560px;margin:0 auto;background:#FFFFFF;border:1px solid #E3E6EE;border-radius:20px;overflow:hidden">
    <div style="background:linear-gradient(120deg,#1C2748 0%,#25335E 100%);padding:22px 30px">
      <div style="color:#FFFFFF;font-size:20px;font-weight:700;letter-spacing:-0.02em">ISF<span style="color:#F1590F">360</span></div>
      <div style="color:rgba(255,255,255,.7);font-size:12px;margin-top:2px">Investigator Site File</div>
    </div>
    <div style="padding:26px 30px;color:#4A5370;font-size:14px;line-height:1.55">
      <p style="margin:0 0 12px;color:#1F2B4D;font-size:16px;font-weight:700">Hello ${escapeHtml(f.visitorName)},</p>
      <p style="margin:0 0 12px">${escapeHtml(f.senderName)} at ${escapeHtml(f.siteName)} has given you read-only access to the Investigator Site File for study <b>${escapeHtml(f.studyCode)}</b> (${escapeHtml(f.type.toLowerCase())} access).</p>
      <p style="margin:0 0 18px">The link works until <b>${escapeHtml(ends)}</b>. You also need an <b>access code</b>, which the site gives you separately (for example by phone). It is not in this email.</p>
      <p style="margin:0 0 22px"><a href="${escapeHtml(f.link)}" style="display:inline-block;background:linear-gradient(180deg,#E2652B 0%,#C9480F 100%);color:#FFFFFF;text-decoration:none;font-weight:600;padding:11px 22px;border-radius:999px">Open the ISF</a></p>
      <p style="margin:0;color:#5F6784;font-size:12.5px">Everything you open is recorded for the site's records. If you did not expect this email, ignore it and tell the site.</p>
    </div>
  </div>
</div>`;
  return { subject, html };
}
