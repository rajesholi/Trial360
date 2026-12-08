-- Part 33d — PDF/A renditions (docs/part33-plan.md D152).
-- document_renditions gets kind 'pdfa' and records the conformance level and the validation result of each PDF/A
-- rendition ('passed' / 'failed' by veraPDF, or 'not_validated' when no per-file validator is configured).

alter table document_renditions drop constraint if exists document_renditions_kind_check;
alter table document_renditions add constraint document_renditions_kind_check check (kind in ('pdf_rendition', 'ocr_text', 'pdfa'));
alter table document_renditions add column if not exists conformance text check (conformance is null or conformance in ('PDF/A-1b', 'PDF/A-2b', 'PDF/A-3b'));
alter table document_renditions add column if not exists validation text check (validation is null or validation in ('passed', 'failed', 'not_validated'));
alter table document_renditions drop constraint if exists document_renditions_pdfa_fields;
alter table document_renditions add constraint document_renditions_pdfa_fields
  check (kind <> 'pdfa' or status <> 'done' or (conformance is not null and validation is not null));
