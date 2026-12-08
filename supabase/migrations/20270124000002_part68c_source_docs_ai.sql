-- Part 68c (docs/part68-plan.md): AI first draft of a study's source documents from the protocol in the ISF.
-- * isf_ai_settings.source_documents: one switch per site, OFF until the PI or ISF owner turns it on
--   (isf_set_source_docs_ai, reason required, written to isf_audit_trail), like Ask Trinity (Part 67).
-- * visit_plan_ai_drafts: what the model returned (after the server's checks), with the protocol file hash, model
--   and prompt version. Written by the server only (service role), never edited or deleted; plan_id / version_id are
--   filled once when the draft version is made.
-- * site360_vp_ai_draft: makes the draft version from a logged AI draft. The content is taken from the log row the
--   server wrote, so a user can't pass their own content in under an AI label. Only the person who asked, within
--   30 minutes, once; refused when the switch is off or a draft already exists.
-- * trinity_usage.kind gains 'source_docs' (internal cost log; counts against the organisation's AI allowance).

alter table public.isf_ai_settings add column if not exists source_documents boolean not null default false;

create or replace function public.isf_set_source_docs_ai(p_site_id uuid, p_enabled boolean, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
  v_old boolean;
  v_reason text := isf_text(p_reason, 3, 'Reason');
begin
  select org_id into v_org from sites where id = p_site_id;
  if v_org is null then raise exception 'Site not found' using errcode = 'P0002'; end if;
  if not isf_config_admin(v_org) then raise exception 'Only the PI or the ISF owner can change AI settings' using errcode = '42501'; end if;
  select source_documents into v_old from isf_ai_settings where site_id = p_site_id;
  insert into isf_ai_settings (site_id, org_id, source_documents, updated_at, updated_by, updated_by_email)
  values (p_site_id, v_org, p_enabled, now(), auth.uid(), jwt_email())
  on conflict (site_id) do update set source_documents = excluded.source_documents, updated_at = now(),
    updated_by = auth.uid(), updated_by_email = jwt_email();
  insert into isf_audit_trail (org_id, site_id, action, previous_value, new_value, signature_reason)
  values (v_org, p_site_id, 'AI source document drafts ' || case when p_enabled then 'switched on' else 'switched off' end,
    coalesce(v_old, false)::text, p_enabled::text, v_reason);
end;
$$;
revoke all on function public.isf_set_source_docs_ai(uuid, boolean, text) from public, anon;
grant execute on function public.isf_set_source_docs_ai(uuid, boolean, text) to authenticated;

create table if not exists public.visit_plan_ai_drafts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  site_id uuid not null references public.sites(id),
  study_id uuid not null references public.studies(id),
  plan_id uuid references public.visit_plans(id),
  version_id uuid references public.visit_plan_versions(id),
  protocol_record_id uuid not null references public.isf_documents(id),
  protocol_version_no integer,
  protocol_sha256 text not null,
  crf_record_id uuid references public.isf_documents(id),
  crf_sha256 text,
  input_kind text not null check (input_kind in ('text', 'pdf')),
  pages_sent integer not null default 0,
  model text not null,
  prompt_version text not null,
  output jsonb not null,
  removed jsonb not null default '[]'::jsonb,
  counts text,
  uncertain_count integer not null default 0,
  requested_by uuid not null,
  requested_by_email text,
  created_at timestamptz not null default now(),
  constraint visit_plan_ai_output_shape check (
    jsonb_typeof(output) = 'object' and jsonb_typeof(output -> 'visits') = 'array'
    and jsonb_typeof(output -> 'assessments') = 'array' and octet_length(output::text) <= 600000)
);
create index if not exists visit_plan_ai_drafts_site on public.visit_plan_ai_drafts (site_id, created_at desc);
alter table public.visit_plan_ai_drafts enable row level security;
drop policy if exists "org members read visit plan ai drafts" on public.visit_plan_ai_drafts;
create policy "org members read visit plan ai drafts" on public.visit_plan_ai_drafts for select to authenticated
  using (org_id = current_org_id());
revoke all on public.visit_plan_ai_drafts from anon;
revoke insert, update, delete, truncate on public.visit_plan_ai_drafts from authenticated;

-- Append-only; binds the service role too. Only plan_id / version_id may be filled, once.
create or replace function public.visit_plan_ai_drafts_guard() returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'AI draft records cannot be deleted' using errcode = '42501'; end if;
  if old.version_id is not null or new.version_id is null
     or (to_jsonb(new) - 'plan_id' - 'version_id') <> (to_jsonb(old) - 'plan_id' - 'version_id') then
    raise exception 'AI draft records cannot be changed' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists visit_plan_ai_drafts_guard on public.visit_plan_ai_drafts;
create trigger visit_plan_ai_drafts_guard before update or delete on public.visit_plan_ai_drafts
  for each row execute function public.visit_plan_ai_drafts_guard();

alter table public.visit_plan_versions drop constraint if exists visit_plan_versions_ai_draft_fk;
alter table public.visit_plan_versions add constraint visit_plan_versions_ai_draft_fk
  foreign key (ai_draft_id) references public.visit_plan_ai_drafts(id);

-- Make a draft version from the caller's logged AI draft (a new plan when the study has none yet).
create or replace function public.site360_vp_ai_draft(p_study uuid, p_name text, p_ai_draft uuid, p_protocol_label text)
returns public.visit_plan_versions
language plpgsql security definer set search_path = public as $$
declare
  w record;
  d visit_plan_ai_drafts;
  p visit_plans;
  v_row visit_plan_versions;
begin
  select * into w from site360_staff_site(p_study, true);
  if not coalesce((select source_documents from isf_ai_settings where site_id = w.site_id), false) then
    raise exception 'ai_off' using errcode = 'P0001';
  end if;
  select * into d from visit_plan_ai_drafts where id = p_ai_draft for update;
  if d.id is null or d.site_id <> w.site_id or d.study_id <> p_study or d.requested_by <> auth.uid()
     or d.version_id is not null or d.created_at < now() - interval '30 minutes' then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  select * into p from visit_plans where site_id = w.site_id and study_id = p_study and deleted_at is null for update;
  if p.id is null then
    if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'plan_name_required' using errcode = 'P0001'; end if;
    insert into visit_plans (org_id, site_id, study_id, name, created_by, created_by_email, created_at)
    values (w.org_id, w.site_id, p_study, trim(p_name), auth.uid(), coalesce(auth.jwt() ->> 'email', 'system'), now())
    returning * into p;
    perform site360_log(w.org_id, w.site_id, p_study, 'visit_plan', p.id, 'Source documents started', null,
      format('%s, drafted by AI', p.name), null);
  elsif exists (select 1 from visit_plan_versions where plan_id = p.id and status = 'draft') then
    raise exception 'draft_exists' using errcode = 'P0001';
  end if;
  insert into visit_plan_versions (plan_id, org_id, site_id, study_id, version_no, status, protocol_label,
    protocol_record_id, crf_record_id, content, ai_draft_id, created_by, created_by_email, created_at, updated_by_email, updated_at)
  values (p.id, p.org_id, p.site_id, p.study_id,
    (select coalesce(max(version_no), 0) + 1 from visit_plan_versions where plan_id = p.id), 'draft',
    nullif(trim(coalesce(p_protocol_label, '')), ''), d.protocol_record_id, d.crf_record_id, d.output, d.id, auth.uid(),
    coalesce(auth.jwt() ->> 'email', 'system'), now(), coalesce(auth.jwt() ->> 'email', 'system'), now())
  returning * into v_row;
  update visit_plan_ai_drafts set plan_id = p.id, version_id = v_row.id where id = d.id;
  perform site360_log(p.org_id, p.site_id, p.study_id, 'visit_plan_version', v_row.id, 'Source documents drafted by AI', null,
    format('Draft version %s: %s, %s items to check (%s, %s)', v_row.version_no, site360_vp_counts(v_row.content),
      d.uncertain_count, d.model, d.prompt_version), null);
  return v_row;
end;
$$;
revoke all on function public.site360_vp_ai_draft(uuid, text, uuid, text) from public, anon;
grant execute on function public.site360_vp_ai_draft(uuid, text, uuid, text) to authenticated;

alter table public.trinity_usage drop constraint if exists trinity_usage_kind_check;
alter table public.trinity_usage add constraint trinity_usage_kind_check
  check (kind in ('chat', 'inspection', 'agent', 'isf_chat', 'source_docs'));
