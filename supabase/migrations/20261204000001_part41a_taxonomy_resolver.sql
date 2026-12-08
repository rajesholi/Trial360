-- Part 41a — RM-01 phase 1 (docs/part41-plan.md): a document's record type is resolved in the taxonomy version its
-- study is pinned to (Part 14f), not the globally active version. Before this, a study still pinned to an older
-- version linked new documents to the active version's artifact rows. Existing links are not changed (filed records
-- keep their classification; migrations map them through document_taxonomy_map).

create or replace function taxonomy_artifact_in_study(p_artifact_num text, p_org uuid, p_study_code text)
returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select a.id from studies s
     join taxonomy_artifacts a on a.version_id = s.taxonomy_version_id and a.artifact_num = p_artifact_num
     where s.org_id = p_org and s.study_id = p_study_code
     order by s.created_at limit 1),
    -- No pinned version (or the number is not in it): the active reference model, as before.
    taxonomy_artifact_for(p_artifact_num)
  )
$$;
revoke all on function taxonomy_artifact_in_study(text, uuid, text) from public, anon;
grant execute on function taxonomy_artifact_in_study(text, uuid, text) to authenticated;

create or replace function documents_link_taxonomy()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' or new.artifact_num is distinct from old.artifact_num then
    new.taxonomy_artifact_id := taxonomy_artifact_in_study(new.artifact_num, new.org_id, new.study_id);
  end if;
  return new;
end;
$$;
