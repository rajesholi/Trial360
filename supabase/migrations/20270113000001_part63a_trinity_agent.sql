-- Part 63a: Trinity agent framework, "propose, then confirm" (docs/part63-plan.md).
-- A run = one task Trinity works on for a user (e.g. "chase missing documents for site 102"). Trinity looks facts up
-- with its read-only tools and saves PROPOSALS: actions a person can already do by hand, with their sources. Nothing
-- happens until a person with the right permission confirms; the action then runs through the normal API as that
-- person. Runs and proposals are AI output: written by the server only, never edited (D202 style), with model,
-- prompt version and cost. New AI switch `trinity_agent`, OFF unless the organisation turns it on (AI-07).
-- TMF360 only. Server times; audit by structure_audit; no deletes.

begin;

-- 1. Switch and usage kind.
alter table public.ai_settings drop constraint if exists ai_settings_feature_check;
alter table public.ai_settings add constraint ai_settings_feature_check check (feature = any (array[
  'classification', 'metadata_extraction', 'pre_qc_checks', 'duplicate_detection', 'summary', 'ocr', 'trinity', 'trinity_agent']));
-- ai_feature_enabled() already defaults every feature except classification and trinity to off.

alter table public.trinity_usage drop constraint if exists trinity_usage_kind_check;
alter table public.trinity_usage add constraint trinity_usage_kind_check check (kind = any (array['chat', 'inspection', 'agent']));
alter table public.trinity_usage add column if not exists run_id uuid;

-- 2. Runs.
create table if not exists public.trinity_agent_runs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  study_id uuid not null references public.studies(id),
  user_id uuid not null,
  skill text not null check (skill ~ '^[a-z_]{3,60}$'),
  input jsonb not null default '{}'::jsonb,
  status text not null default 'running' check (status in ('running', 'completed', 'failed')),
  model text,
  prompt_version text not null,
  steps jsonb not null default '[]'::jsonb,
  summary text,
  proposals_count integer not null default 0,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  cache_read_tokens integer not null default 0,
  cache_write_tokens integer not null default 0,
  cost_usd numeric(12, 6) not null default 0,
  error text,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create index if not exists trinity_agent_runs_study on public.trinity_agent_runs (study_id, created_at desc);

-- 3. Proposals.
create table if not exists public.trinity_proposals (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.trinity_agent_runs(id),
  org_id uuid not null references public.organizations(id),
  study_id uuid not null references public.studies(id),
  skill text not null,
  action_type text not null check (action_type ~ '^[a-z_]{3,60}$'),
  title text not null check (length(title) <= 300),
  rationale text check (length(rationale) <= 4000),
  proposed_payload jsonb not null,
  sources jsonb not null default '[]'::jsonb,
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'rejected', 'expired', 'executed', 'failed')),
  final_payload jsonb,
  edited boolean not null default false,
  decided_by uuid,
  decided_at timestamptz,
  decision_reason text,
  executed_at timestamptz,
  execution_result jsonb,
  expires_at timestamptz not null default (now() + interval '7 days'),
  created_at timestamptz not null default now()
);
create index if not exists trinity_proposals_study on public.trinity_proposals (study_id, status, created_at desc);
create index if not exists trinity_proposals_run on public.trinity_proposals (run_id);

alter table public.document_requests drop constraint if exists document_requests_proposal_fkey;
alter table public.document_requests add constraint document_requests_proposal_fkey foreign key (proposal_id) references public.trinity_proposals(id);

-- 4. Guards. Runs: only a running run may be closed, once; the input and identity never change.
create or replace function public.trinity_agent_runs_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now(); new.status := 'running'; new.completed_at := null;
    return new;
  end if;
  if (new.org_id, new.study_id, new.user_id, new.skill, new.input, new.prompt_version, new.created_at)
     is distinct from (old.org_id, old.study_id, old.user_id, old.skill, old.input, old.prompt_version, old.created_at) then
    raise exception 'A Trinity run cannot be changed' using errcode = 'check_violation';
  end if;
  if old.status <> 'running' then
    raise exception 'A finished Trinity run cannot be changed' using errcode = 'check_violation';
  end if;
  if new.status <> 'running' then new.completed_at := now(); end if;
  return new;
end;
$$;
drop trigger if exists trinity_agent_runs_guard on public.trinity_agent_runs;
create trigger trinity_agent_runs_guard before insert or update on public.trinity_agent_runs
  for each row execute function public.trinity_agent_runs_guard();

-- Proposals: what Trinity proposed never changes. pending -> confirmed | rejected | expired; confirmed -> executed | failed.
create or replace function public.trinity_proposals_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now(); new.status := 'pending'; new.final_payload := null; new.edited := false;
    new.decided_by := null; new.decided_at := null; new.decision_reason := null; new.executed_at := null; new.execution_result := null;
    new.expires_at := greatest(new.expires_at, now() + interval '1 hour');
    return new;
  end if;
  if (new.run_id, new.org_id, new.study_id, new.skill, new.action_type, new.title, new.rationale, new.proposed_payload, new.sources, new.expires_at, new.created_at)
     is distinct from (old.run_id, old.org_id, old.study_id, old.skill, old.action_type, old.title, old.rationale, old.proposed_payload, old.sources, old.expires_at, old.created_at) then
    raise exception 'What Trinity proposed cannot be changed' using errcode = 'check_violation';
  end if;
  if new.status is distinct from old.status then
    if not ((old.status = 'pending' and new.status in ('confirmed', 'rejected', 'expired'))
         or (old.status = 'confirmed' and new.status in ('executed', 'failed'))) then
      raise exception 'Proposal status cannot go from % to %', old.status, new.status using errcode = 'check_violation';
    end if;
    if old.status = 'pending' and new.status in ('confirmed', 'rejected') then
      if old.expires_at < now() then
        raise exception 'This proposal has expired' using errcode = 'check_violation';
      end if;
      if new.decided_by is null then
        raise exception 'A decision needs the person who made it' using errcode = 'check_violation';
      end if;
      if new.status = 'rejected' and length(trim(coalesce(new.decision_reason, ''))) < 3 then
        raise exception 'Rejecting a proposal needs a reason' using errcode = 'check_violation';
      end if;
      new.decided_at := now();
    elsif new.status in ('executed', 'failed') then
      new.executed_at := now();
      new.decided_by := old.decided_by; new.decided_at := old.decided_at; new.final_payload := old.final_payload; new.edited := old.edited;
    else
      new.decided_at := now();
    end if;
  else
    new.decided_by := old.decided_by; new.decided_at := old.decided_at; new.final_payload := old.final_payload;
    new.edited := old.edited; new.executed_at := old.executed_at; new.execution_result := old.execution_result;
  end if;
  return new;
end;
$$;
drop trigger if exists trinity_proposals_guard on public.trinity_proposals;
create trigger trinity_proposals_guard before insert or update on public.trinity_proposals
  for each row execute function public.trinity_proposals_guard();

drop trigger if exists trinity_agent_runs_audit on public.trinity_agent_runs;
create trigger trinity_agent_runs_audit after insert or update on public.trinity_agent_runs for each row execute function structure_audit();
drop trigger if exists trinity_proposals_audit on public.trinity_proposals;
create trigger trinity_proposals_audit after insert or update on public.trinity_proposals for each row execute function structure_audit();

-- 5. Row-level security: written by the server only (service role). Read by study members who may act on them
--    (edit_study) or by the person who asked for the run, always within study access.
alter table public.trinity_agent_runs enable row level security;
alter table public.trinity_proposals enable row level security;
revoke all on public.trinity_agent_runs, public.trinity_proposals from anon;
revoke insert, update, delete, truncate on public.trinity_agent_runs, public.trinity_proposals from authenticated;

drop policy if exists "study team reads trinity runs" on public.trinity_agent_runs;
create policy "study team reads trinity runs" on public.trinity_agent_runs for select to authenticated
  using (org_id in (select ur.org_id from user_roles ur where ur.user_id = auth.uid() and ur.is_active)
         and can_access_study_id(study_id) and (user_id = auth.uid() or has_org_permission(org_id, 'edit_study')));
drop policy if exists "study team reads trinity proposals" on public.trinity_proposals;
create policy "study team reads trinity proposals" on public.trinity_proposals for select to authenticated
  using (org_id in (select ur.org_id from user_roles ur where ur.user_id = auth.uid() and ur.is_active)
         and can_access_study_id(study_id)
         and (has_org_permission(org_id, 'edit_study') or exists (select 1 from trinity_agent_runs r where r.id = trinity_proposals.run_id and r.user_id = auth.uid())));

commit;
