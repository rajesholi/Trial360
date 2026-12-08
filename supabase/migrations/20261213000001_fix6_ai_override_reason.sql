-- Fix 6 (docs/fix6-plan.md): the person's reason for filing against an AI warning is kept with the AI decision.
-- settle_ai_recommendations gets an optional p_note; when given it replaces 'Settled at filing' as the decision note.
-- Same logic as 20261026000001 otherwise. A classification with no suggestion (AI found no clear match or said
-- "not a trial record") settles as 'modified': the person chose differently from the AI.
begin;

drop function if exists settle_ai_recommendations(uuid);

create or replace function settle_ai_recommendations(p_intake uuid, p_note text default null) returns integer
language plpgsql security definer set search_path = public as $$
declare
  i intake_items;
  d documents;
  r ai_recommendations;
  v_final jsonb;
  v_same boolean;
  v_n integer := 0;
  v_note text := coalesce(nullif(trim(coalesce(p_note, '')), ''), 'Settled at filing');
  k text;
begin
  select * into i from intake_items where id = p_intake;
  if not found or not can_access_study_id(i.study_id) then raise exception 'Not found' using errcode = '42501'; end if;
  select * into d from documents where id = i.filed_document_id;
  if not found then return 0; end if;
  for r in select * from ai_recommendations where intake_item_id = p_intake and status in ('pending', 'accepted') for update loop
    if r.feature = 'classification' then
      v_final := jsonb_build_object('artifact_num', d.artifact_num);
      v_same := coalesce((r.output -> 'suggestions' -> 0 ->> 'artifact_num') = d.artifact_num, false);
    elsif r.feature = 'metadata_extraction' then
      v_final := jsonb_build_object('title', i.title, 'version_label', i.version_label, 'effective_date', i.effective_date, 'owner', i.owner,
                                    'study_site_id', i.study_site_id, 'study_country_id', i.study_country_id);
      v_same := true;
      for k in select jsonb_object_keys(r.output -> 'fields') loop
        if v_final ? k and (r.output -> 'fields' -> k ->> 'value') is not null
           and (r.output -> 'fields' -> k ->> 'value') is distinct from (v_final ->> k) then v_same := false; end if;
      end loop;
    else
      if r.status = 'pending' then
        update ai_recommendations set status = 'noted', decided_by = auth.uid(), decision_note = 'Filed after review' where id = r.id;
        v_n := v_n + 1;
      end if;
      continue;
    end if;
    update ai_recommendations set status = case when v_same then 'accepted' else 'modified' end, final_value = v_final, decided_by = auth.uid(),
      decision_note = case when r.feature = 'classification' then v_note else 'Settled at filing' end
      where id = r.id and (r.status = 'pending' or not v_same);
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;
revoke all on function settle_ai_recommendations(uuid, text) from public, anon;
grant execute on function settle_ai_recommendations(uuid, text) to authenticated;

commit;
