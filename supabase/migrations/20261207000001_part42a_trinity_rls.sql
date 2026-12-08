-- Part 42a — lock down the Trinity tables (docs/part42-plan.md).
-- Each table had one policy: ALL to public using (true), so the anon key could read and change every row.
-- These tables keep text keys: org_id is the organisation uuid as text, study_id is the study code.

begin;

drop policy if exists "org members can manage vault" on public.study_vault;
drop policy if exists "org members can manage study identity" on public.study_identity;
drop policy if exists "users can manage own trinity chats" on public.trinity_chats;
drop policy if exists "users can manage trinity memory" on public.trinity_memory;
drop policy if exists "org members can manage inspection questions" on public.inspection_questions;
drop policy if exists "org members can manage findings" on public.trinity_findings;
drop policy if exists "users can manage trinity suggestions" on public.trinity_suggestions;

-- No anonymous access, and no hard deletes (rows are retired with is_active = false).
revoke all on public.study_vault, public.study_identity, public.trinity_chats, public.trinity_memory,
  public.inspection_questions, public.trinity_findings, public.trinity_suggestions from anon;
revoke delete, truncate on public.study_vault, public.study_identity, public.trinity_chats, public.trinity_memory,
  public.inspection_questions, public.trinity_findings, public.trinity_suggestions from authenticated;
-- Unused by any code: read only.
revoke insert, update on public.trinity_findings, public.trinity_suggestions from authenticated;

alter table public.study_vault enable row level security;
alter table public.study_identity enable row level security;
alter table public.trinity_chats enable row level security;
alter table public.trinity_memory enable row level security;
alter table public.inspection_questions enable row level security;
alter table public.trinity_findings enable row level security;
alter table public.trinity_suggestions enable row level security;

-- Study-scoped, shared by the study team.
create policy "study members read vault" on public.study_vault for select to authenticated
  using (org_id = current_org_id()::text and can_access_study(auth.uid(), study_id, current_org_id()));
create policy "study uploaders add vault" on public.study_vault for insert to authenticated
  with check (org_id = current_org_id()::text and can_access_study(auth.uid(), study_id, current_org_id())
    and has_org_permission(current_org_id(), 'upload_document'));
create policy "study uploaders change vault" on public.study_vault for update to authenticated
  using (org_id = current_org_id()::text and can_access_study(auth.uid(), study_id, current_org_id())
    and has_org_permission(current_org_id(), 'upload_document'))
  with check (org_id = current_org_id()::text and can_access_study(auth.uid(), study_id, current_org_id()));

create policy "study members read identity" on public.study_identity for select to authenticated
  using (org_id = current_org_id()::text and can_access_study(auth.uid(), study_id, current_org_id()));
create policy "study uploaders add identity" on public.study_identity for insert to authenticated
  with check (org_id = current_org_id()::text and can_access_study(auth.uid(), study_id, current_org_id())
    and has_org_permission(current_org_id(), 'upload_document'));
create policy "study uploaders change identity" on public.study_identity for update to authenticated
  using (org_id = current_org_id()::text and can_access_study(auth.uid(), study_id, current_org_id())
    and has_org_permission(current_org_id(), 'upload_document'))
  with check (org_id = current_org_id()::text and can_access_study(auth.uid(), study_id, current_org_id()));

-- Personal: each user sees only their own chats and memory, in studies they can access.
create policy "own trinity chats" on public.trinity_chats for all to authenticated
  using (user_id = auth.uid()::text and org_id = current_org_id()::text and can_access_study(auth.uid(), study_id, current_org_id()))
  with check (user_id = auth.uid()::text and org_id = current_org_id()::text and can_access_study(auth.uid(), study_id, current_org_id()));
create policy "own trinity memory" on public.trinity_memory for all to authenticated
  using (user_id = auth.uid()::text and org_id = current_org_id()::text and can_access_study(auth.uid(), study_id, current_org_id()))
  with check (user_id = auth.uid()::text and org_id = current_org_id()::text and can_access_study(auth.uid(), study_id, current_org_id()));

-- Organisation-level question bank.
create policy "org members read inspection questions" on public.inspection_questions for select to authenticated
  using (org_id = current_org_id()::text);
create policy "quality add inspection questions" on public.inspection_questions for insert to authenticated
  with check (org_id = current_org_id()::text and has_org_permission(current_org_id(), 'run_quality_checks'));
create policy "quality change inspection questions" on public.inspection_questions for update to authenticated
  using (org_id = current_org_id()::text and has_org_permission(current_org_id(), 'run_quality_checks'))
  with check (org_id = current_org_id()::text);

create policy "study members read trinity findings" on public.trinity_findings for select to authenticated
  using (org_id = current_org_id()::text and can_access_study(auth.uid(), study_id, current_org_id()));
create policy "study members read trinity suggestions" on public.trinity_suggestions for select to authenticated
  using (org_id = current_org_id()::text and can_access_study(auth.uid(), study_id, current_org_id()));

commit;
