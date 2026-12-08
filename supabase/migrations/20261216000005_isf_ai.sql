-- ISF rebuild Phase 4 (docs/isf/plan.md): AI filing suggestions, ISF-owned (no TMF360 ai_settings/ai_recommendations).
-- * isf_ai_settings: one switch per site, OFF until the PI or ISF owner turns it on (isf_set_ai_setting, audited).
-- * isf_ai_suggestions: every suggestion the AI made for an upload receipt (model, prompt version, outcome, confidence,
--   evidence). Written by the API with the service role; read by the study's site users. Append-only except for the
--   decision fields, which only isf_add_record sets, in the same transaction as the filing: accepted (top suggestion
--   filed) or changed, the placeholder chosen, and the reason when filing against an AI warning (Fix 6 rule:
--   "not a trial record", or a placeholder that was only a hidden weak guess, needs at least 10 characters).
begin;

create table if not exists isf_ai_settings (
  site_id uuid primary key references sites(id),
  org_id uuid not null references organizations(id),
  filing_suggestions boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  updated_by_email text
);
alter table isf_ai_settings enable row level security;
drop policy if exists "site members read isf ai settings" on isf_ai_settings;
create policy "site members read isf ai settings" on isf_ai_settings for select
  using (org_id in (select org_id from user_roles where user_id = auth.uid() and is_active));

create table if not exists isf_ai_suggestions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  site_id uuid not null references sites(id),
  study_id uuid not null references studies(id),
  receipt_id uuid not null references isf_upload_receipts(id),
  file_hash text not null,
  model text not null,
  prompt_version text not null,
  outcome text not null check (outcome in ('prefill', 'suggest', 'no_clear_match', 'not_trial_record')),
  is_trial_record boolean not null,
  overall_reason text,
  overall_evidence jsonb not null default '[]',
  suggestions jsonb not null default '[]',
  low_confidence_guesses jsonb not null default '[]',
  requested_by uuid not null,
  created_at timestamptz not null default now(),
  decision text check (decision in ('accepted', 'changed')),
  decided_item_id uuid references isf_index_items(id),
  record_id uuid references isf_documents(id),
  override_reason text,
  decided_by uuid,
  decided_at timestamptz
);
create index if not exists isf_ai_suggestions_receipt on isf_ai_suggestions (receipt_id);
create index if not exists isf_ai_suggestions_site_study on isf_ai_suggestions (site_id, study_id);
alter table isf_ai_suggestions enable row level security;
drop policy if exists "site study members read isf ai suggestions" on isf_ai_suggestions;
create policy "site study members read isf ai suggestions" on isf_ai_suggestions for select
  using (site360_can_access_study(org_id, study_id));

-- What the AI said can never change; the decision is set once.
create or replace function isf_ai_suggestions_guard() returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'isf_ai_suggestions is append-only' using errcode = '42501'; end if;
  if (new.org_id, new.site_id, new.study_id, new.receipt_id, new.file_hash, new.model, new.prompt_version, new.outcome, new.is_trial_record,
      new.overall_reason, new.overall_evidence, new.suggestions, new.low_confidence_guesses, new.requested_by, new.created_at)
     is distinct from (old.org_id, old.site_id, old.study_id, old.receipt_id, old.file_hash, old.model, old.prompt_version, old.outcome, old.is_trial_record,
      old.overall_reason, old.overall_evidence, old.suggestions, old.low_confidence_guesses, old.requested_by, old.created_at) then
    raise exception 'An AI suggestion can''t be changed' using errcode = '42501';
  end if;
  if old.decision is not null then raise exception 'The decision on this AI suggestion is already recorded' using errcode = '42501'; end if;
  return new;
end;
$$;
drop trigger if exists isf_ai_suggestions_guard on isf_ai_suggestions;
create trigger isf_ai_suggestions_guard before update or delete on isf_ai_suggestions for each row execute function isf_ai_suggestions_guard();

create or replace function isf_set_ai_setting(p_site_id uuid, p_enabled boolean, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
  v_old boolean;
  v_reason text := isf_text(p_reason, 3, 'Reason');
begin
  select org_id into v_org from sites where id = p_site_id;
  if v_org is null then raise exception 'Site not found' using errcode = 'P0002'; end if;
  if not isf_config_admin(v_org) then raise exception 'Only the PI or the ISF owner can change AI settings' using errcode = '42501'; end if;
  select filing_suggestions into v_old from isf_ai_settings where site_id = p_site_id;
  insert into isf_ai_settings (site_id, org_id, filing_suggestions, updated_at, updated_by, updated_by_email)
  values (p_site_id, v_org, p_enabled, now(), auth.uid(), jwt_email())
  on conflict (site_id) do update set filing_suggestions = excluded.filing_suggestions, updated_at = now(), updated_by = auth.uid(), updated_by_email = jwt_email();
  insert into isf_audit_trail (org_id, site_id, action, previous_value, new_value, signature_reason)
  values (v_org, p_site_id, 'ISF AI filing suggestions ' || case when p_enabled then 'switched on' else 'switched off' end,
    coalesce(v_old, false)::text, p_enabled::text, v_reason);
end;
$$;

------------------------------------------------------------------------------
-- isf_add_record: same as 20261216000003, plus settling the AI suggestion made for this upload (if any).
------------------------------------------------------------------------------
drop function if exists isf_add_record(uuid, uuid, text, text, date, date, date, text, text);
create or replace function isf_add_record(p_item uuid, p_receipt uuid, p_title text, p_record_label text, p_received_date date,
  p_effective_date date, p_expiry_date date, p_paper_location text, p_note text, p_ai_override_reason text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  i isf_index_items;
  r isf_upload_receipts;
  d isf_documents;
  s isf_ai_suggestions;
  v_artifact text;
  v_title text := isf_text(p_title, 2, 'Title');
  v_filed text;
  v_override text := nullif(btrim(coalesce(p_ai_override_reason, '')), '');
begin
  select * into i from isf_index_items where id = p_item for update;
  if not found or not site360_can_access_study(i.org_id, i.study_id) then raise exception 'Placeholder not found' using errcode = 'P0002'; end if;
  if i.applicability = 'Not Applicable' then
    raise exception '% is Not Applicable for this study; make it Applicable before filing', i.subartifact_code using errcode = '22023';
  end if;
  perform isf_check_dates(p_received_date, p_effective_date, p_expiry_date);
  r := isf_take_receipt(p_receipt, i.site_id, i.study_id);

  -- The latest AI suggestion for this upload, if one was asked for.
  select * into s from isf_ai_suggestions where receipt_id = r.id order by created_at desc limit 1 for update;
  if found and (s.outcome = 'not_trial_record'
      or (s.outcome = 'no_clear_match' and exists (select 1 from jsonb_array_elements(s.low_confidence_guesses) g where g->>'subartifact_code' = i.subartifact_code)))
     and length(coalesce(v_override, '')) < 10 then
    raise exception 'The AI flagged this file. Say why you are filing it here (at least 10 characters).' using errcode = '22023';
  end if;

  select name into v_artifact from isf_rm_artifacts where version = i.rm_version and code = i.artifact_code;
  v_filed := isf_filed_name(i.study_id, i.site_id, i.subartifact_code, 1, r.file_name);

  insert into isf_documents (org_id, site_id, study_id, title, zone, section, artifact_num, artifact_name, index_item_id, subartifact_code,
    record_label, paper_location, received_date, effective_date, expiry_date, version, version_no, status,
    file_path, file_name, file_size, file_hash, filed_name, comments)
  values (i.org_id, i.site_id, i.study_id, v_title, i.zone_code, i.section_code, i.artifact_code, v_artifact, i.id, i.subartifact_code,
    nullif(btrim(coalesce(p_record_label, '')), ''), nullif(btrim(coalesce(p_paper_location, '')), ''), p_received_date, p_effective_date, p_expiry_date,
    '1', 1, 'Draft', r.path, r.file_name, r.file_size, r.file_hash, v_filed,
    case when nullif(btrim(coalesce(p_note, '')), '') is not null then isf_note(null, p_note) end)
  returning * into d;

  insert into isf_document_versions (document_id, org_id, site_id, study_id, version_no, file_path, file_name, filed_name, file_size, file_hash,
    mime_type, note, uploaded_by, uploaded_by_email, receipt_id)
  values (d.id, d.org_id, d.site_id, d.study_id, 1, r.path, r.file_name, v_filed, r.file_size, r.file_hash, r.mime_type,
    nullif(btrim(coalesce(p_note, '')), ''), auth.uid(), jwt_email(), r.id);

  perform isf_record_audit(d, 'ISF record filed: ' || i.subartifact_code, null, format('%s (v1, sha256 %s)', v_filed, r.file_hash), null);

  if s.id is not null then
    update isf_ai_suggestions set record_id = d.id, decided_item_id = i.id, decided_by = auth.uid(), decided_at = now(), override_reason = v_override,
      decision = case when s.suggestions->0->>'subartifact_code' = i.subartifact_code then 'accepted' else 'changed' end
    where id = s.id;
    perform isf_record_audit(d, 'ISF AI suggestion ' || case when s.suggestions->0->>'subartifact_code' = i.subartifact_code then 'accepted' else 'not used' end,
      s.suggestions->0->>'subartifact_code', i.subartifact_code, v_override);
  end if;
  return d.id;
end;
$$;

revoke all on function isf_set_ai_setting(uuid, boolean, text), isf_add_record(uuid, uuid, text, text, date, date, date, text, text, text) from public, anon;
grant execute on function isf_set_ai_setting(uuid, boolean, text), isf_add_record(uuid, uuid, text, text, date, date, date, text, text, text) to authenticated;

commit;
