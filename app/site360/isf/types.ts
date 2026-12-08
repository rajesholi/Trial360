// ISF data types (mirror /api/v1/isf/index, isf_documents, isf_document_versions). No imports: shared by UI and pure logic.
export type Applicability = 'Applicable' | 'Not Applicable' | 'Provided by Sponsor';
export type Counts = { total: number; core: number; applicable: number; notApplicable: number; sponsor: number; naPending: number; reassessDue: number };
export type Item = {
  id: string; subartifact_code: string; artifact_code: string; section_code: string; zone_code: string; name: string; tmf_artifact: string | null;
  inclusion: 'Core' | 'Recommended'; applicability: Applicability; expected_count: number;
  na_rationale: string | null; na_proposed_by: string | null; na_proposed_by_email: string | null; na_proposed_at: string | null;
  na_approved_by_email: string | null; na_approved_at: string | null; reassess_due: boolean; reassess_reason: string | null;
  updated_at: string; updated_by_email: string | null;
};
export type Artifact = { code: string; name: string; tmf_artifact: string | null; items: Item[]; counts: Counts };
export type Section = { code: string; name: string; artifacts: Artifact[]; counts: Counts };
export type Zone = { code: string; name: string; sections: Section[]; counts: Counts };
export type IndexData = {
  index: { id: string; org_id: string; site_id: string; study_id: string; rm_version: string; started_at: string; started_by_email: string | null } | null;
  model?: { version: string; title: string };
  zones?: Zone[]; counts?: Counts;
};
export type RecordStatus = 'Draft' | 'Under Review' | 'Approved' | 'Archived';
export type IsfRecord = {
  id: string; org_id: string; site_id: string; study_id: string; title: string; status: RecordStatus;
  zone: string | null; section: string | null; artifact_num: string | null; artifact_name: string | null;
  index_item_id: string | null; subartifact_code: string | null; record_label: string | null; paper_location: string | null;
  received_date: string | null; effective_date: string | null; expiry_date: string | null;
  version: string | null; version_no: number | null; file_path: string | null; file_name: string | null; file_size: number | null;
  file_hash: string | null; filed_name: string | null; comments: string | null;
  uploaded_by: string | null; uploaded_by_email: string | null; created_at: string; updated_at: string | null;
  submitted_at: string | null; submitted_by_email: string | null; approved_at: string | null; approved_by_email: string | null;
  archived_at: string | null; archived_by: string | null; archive_reason: string | null; pre_archive_status: string | null;
};
export type RecordVersion = {
  id: string; version_no: number; file_path: string; file_name: string; filed_name: string; file_size: number; file_hash: string;
  note: string | null; uploaded_by: string | null; uploaded_by_email: string | null; created_at: string;
};
export type Study = { id: string; study_id: string | null; protocol?: string | null };
export type Site = { id: string; org_id: string; site_name: string; site_code: string | null; pi_name: string | null; status: string | null };
export type Me = { id: string; email: string; role: string; name: string };
export type Restriction = { section_code: string; allowed_roles: string[]; is_active: boolean; updated_at: string; updated_by_email: string | null };
export type Person = {
  user_id: string; email: string | null; name: string | null; role: string; via: string; has_access: boolean; reason: string | null;
  trained_on: string | null; valid_until: string | null; training_id: string | null;
};
export type Training = {
  id: string; user_id: string; user_email: string | null; topic: string; trained_on: string; valid_until: string | null; evidence_record_id: string | null;
  recorded_by_email: string | null; created_at: string; revoked_at: string | null; revoked_by_email: string | null; revoke_reason: string | null;
};
export type AccessReview = { id: string; reviewed_by_email: string | null; reviewed_at: string; people: Person[]; notes: string; next_due: string };
/** GET /api/v1/isf/index/:id/controls (Phase 5). */
export type Controls = {
  training_required: boolean; access_review_months: number; next_review_due: string;
  restrictions: Restriction[]; people: Person[]; training: Training[]; reviews: AccessReview[];
};
