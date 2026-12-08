-- Part 42b — Trinity server API (docs/part42-plan.md).
-- * trinity_inspection_runs: each inspection simulation is stored AI output (D202), written by the server only, never edited.
-- * Server clocks on the Trinity tables: whatever a client sends for these times is ignored (Rule 10).
-- * Vault removals are soft, with who / when stamped by the database and the reason kept on the row.
-- * AI switch 'trinity' (AI-07): on unless the organisation turns it off.

begin;

------------------------------------------------------------------------------
-- Inspection runs
------------------------------------------------------------------------------
create table if not exists trinity_inspection_runs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  study_id uuid not null references studies(id),
  model text not null,
  model_version text not null,
  prompt_version text not null,
  inputs jsonb not null,
  results jsonb not null,
  counts jsonb not null,
  score numeric,
  summary text,
  requested_by uuid not null,
  created_at timestamptz not null default now()
);
create index if not exists trinity_inspection_runs_study on trinity_inspection_runs (study_id, created_at desc);

alter table trinity_inspection_runs enable row level security;
revoke all on trinity_inspection_runs from anon;
revoke insert, update, delete, truncate on trinity_inspection_runs from authenticated;
drop policy if exists "study members read inspection runs" on trinity_inspection_runs;
create policy "study members read inspection runs" on trinity_inspection_runs for select to authenticated
  using (org_id = current_org_id() and can_access_study_id(study_id));

create or replace function trinity_inspection_runs_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
    return new;
  end if;
  raise exception 'Inspection runs are a permanent record and cannot be changed or deleted';
end;
$$;
drop trigger if exists trinity_inspection_runs_guard on trinity_inspection_runs;
create trigger trinity_inspection_runs_guard before insert or update or delete on trinity_inspection_runs
  for each row execute function trinity_inspection_runs_guard();

------------------------------------------------------------------------------
-- Server clocks
------------------------------------------------------------------------------
create or replace function trinity_chats_stamp() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
  else
    new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists trinity_chats_stamp on trinity_chats;
create trigger trinity_chats_stamp before insert or update on trinity_chats
  for each row execute function trinity_chats_stamp();

alter table study_vault add column if not exists removed_at timestamptz;
alter table study_vault add column if not exists removed_by uuid;
alter table study_vault add column if not exists removal_reason text;

create or replace function study_vault_stamp() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.uploaded_at := now();
    new.is_active := true;
    new.removed_at := null; new.removed_by := null; new.removal_reason := null;
    return new;
  end if;
  new.uploaded_at := old.uploaded_at;
  if not old.is_active and new.is_active then
    raise exception 'A removed vault document cannot be restored; upload it again';
  end if;
  if old.is_active and not new.is_active then
    if coalesce(length(trim(new.removal_reason)), 0) < 3 then
      raise exception 'Give a reason for removing the vault document';
    end if;
    new.removed_at := now();
    new.removed_by := auth.uid();
  else
    new.removed_at := old.removed_at; new.removed_by := old.removed_by; new.removal_reason := old.removal_reason;
  end if;
  return new;
end;
$$;
drop trigger if exists study_vault_stamp on study_vault;
create trigger study_vault_stamp before insert or update on study_vault
  for each row execute function study_vault_stamp();

-- The identity profile is AI output: keep which model and prompt produced it.
alter table study_identity add column if not exists model text;
alter table study_identity add column if not exists prompt_version text;

create or replace function study_identity_stamp() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then new.extracted_at := now(); else new.extracted_at := old.extracted_at; end if;
  return new;
end;
$$;
drop trigger if exists study_identity_stamp on study_identity;
create trigger study_identity_stamp before insert or update on study_identity
  for each row execute function study_identity_stamp();

create or replace function inspection_questions_stamp() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then new.created_at := now(); else new.created_at := old.created_at; end if;
  return new;
end;
$$;
drop trigger if exists inspection_questions_stamp on inspection_questions;
create trigger inspection_questions_stamp before insert or update on inspection_questions
  for each row execute function inspection_questions_stamp();

------------------------------------------------------------------------------
-- AI switch
------------------------------------------------------------------------------
alter table ai_settings drop constraint if exists ai_settings_feature_check;
alter table ai_settings add constraint ai_settings_feature_check
  check (feature in ('classification', 'metadata_extraction', 'pre_qc_checks', 'duplicate_detection', 'summary', 'ocr', 'trinity'));

create or replace function ai_feature_enabled(p_org uuid, p_feature text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select enabled from ai_settings where org_id = p_org and feature = p_feature), p_feature in ('classification', 'trinity'))
$$;

commit;
