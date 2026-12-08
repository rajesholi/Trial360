-- OCR for scans is on by default (owner, 2026-12-05). With no ai_settings row for 'ocr', the organisation's scans
-- are read by OCR; an admin can still switch it off in AI settings (a row with enabled = false, reason required).
-- Defaults: classification, ocr and trinity on; every other AI feature off. Keep in step with FEATURES in lib/api/ai.ts.
create or replace function ai_feature_enabled(p_org uuid, p_feature text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select enabled from ai_settings where org_id = p_org and feature = p_feature), p_feature in ('classification', 'ocr', 'trinity'))
$$;
