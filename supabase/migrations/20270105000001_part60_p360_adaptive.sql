-- Part 60 (docs/part55-60-plan.md, D32, O8): adaptive questionnaires (CAT).
-- * instrument_versions.adaptive: item parameters and stop rules (checked by lib/p360/cat.ts checkBank before saving).
--   Null = a normal questionnaire. Draft only; frozen on publish (p360_version_guard); copied to a new version.
-- * p360_cat_scores: the score of each adaptive answer (theta, standard error, T-score, questions asked, engine),
--   written by the server after it replays the test from the answers (service role only); append-only.
-- No PROMIS item bank is shipped until the HealthMeasures licence terms are confirmed (O8); the library records the
-- licence of any bank like any other questionnaire.
begin;

alter table instrument_versions add column if not exists adaptive jsonb;
alter table instrument_versions drop constraint if exists instrument_versions_adaptive_check;
alter table instrument_versions add constraint instrument_versions_adaptive_check check (adaptive is null or jsonb_typeof(adaptive) = 'object');

create table if not exists p360_cat_scores (
  response_id uuid primary key references participant_responses(id),
  org_id uuid not null references organizations(id),
  participant_id uuid not null references participants(id),
  instrument_version_id uuid not null references instrument_versions(id),
  engine text not null,
  theta numeric not null,
  se numeric not null,
  t_score numeric not null,
  items_asked text[] not null,
  created_at timestamptz not null default now()
);
create index if not exists p360_cat_scores_participant on p360_cat_scores (participant_id);
alter table p360_cat_scores enable row level security;
drop policy if exists "study staff read p360 cat scores" on p360_cat_scores;
create policy "study staff read p360 cat scores" on p360_cat_scores for select using (p360_staff_can(participant_id));
revoke insert, update, delete on p360_cat_scores from anon, authenticated;
drop trigger if exists p360_cat_scores_append_only on p360_cat_scores;
create trigger p360_cat_scores_append_only before update or delete on p360_cat_scores
  for each row execute function p360_followup_guard();

-- ── Library: adaptive parameters of a draft ───────────────────────────────────────────────────────────────────────
create or replace function p360_save_adaptive(p_version uuid, p_adaptive jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  v instrument_versions;
  ins instruments;
begin
  select * into v from instrument_versions where id = p_version for update;
  if v.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into ins from instruments where id = v.instrument_id;
  if not p360_library_can_edit(ins.org_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if v.status <> 'draft' then raise exception 'version_frozen' using errcode = 'P0001'; end if;
  update instrument_versions set adaptive = p_adaptive, updated_at = now() where id = p_version;
  perform p360_log_org(ins.org_id, case when p_adaptive is null then 'Adaptive parameters removed' else 'Adaptive parameters saved' end,
    jsonb_build_object('instrument_id', ins.id, 'version_id', v.id, 'version', v.version_label,
                       'items', coalesce((select count(*) from jsonb_object_keys(coalesce(p_adaptive -> 'items', '{}'::jsonb))), 0),
                       'min_items', p_adaptive -> 'min_items', 'max_items', p_adaptive -> 'max_items', 'se_stop', p_adaptive -> 'se_stop'));
end;
$$;

-- ── Server: record the score of an adaptive answer (after replaying it) ───────────────────────────────────────────
create or replace function p360_record_cat_score(p_response uuid, p_engine text, p_theta numeric, p_se numeric, p_t numeric, p_items text[])
returns void
language plpgsql security definer set search_path = public as $$
declare
  r participant_responses;
  p participants;
begin
  select * into r from participant_responses where id = p_response;
  if r.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into p from participants where id = r.participant_id;
  insert into p360_cat_scores (response_id, org_id, participant_id, instrument_version_id, engine, theta, se, t_score, items_asked)
  values (r.id, p.org_id, p.id, r.instrument_version_id, p_engine, p_theta, p_se, p_t, p_items);
  perform p360_log(p.id, 'adaptive_scored', 'system', jsonb_build_object('response_id', r.id, 'engine', p_engine,
    't_score', p_t, 'se', p_se, 'items_asked', to_jsonb(p_items)));
end;
$$;

-- Same as Part 57, plus copying the adaptive parameters.
create or replace function p360_new_version(p_instrument uuid, p_change_note text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  ins instruments;
  src instrument_versions;
  v_id uuid;
  v_label text;
begin
  select * into ins from instruments where id = p_instrument and deleted_at is null;
  if ins.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  if not p360_library_can_edit(ins.org_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext('p360_version:' || p_instrument::text));
  if exists (select 1 from instrument_versions where instrument_id = p_instrument and status = 'draft') then
    raise exception 'draft_exists' using errcode = 'P0001';
  end if;
  select * into src from instrument_versions where instrument_id = p_instrument and status in ('published', 'retired')
    and questionnaire is not null order by created_at desc limit 1;
  select (coalesce(max(case when version_label ~ '^\d+$' then version_label::integer end), 0) + 1)::text into v_label
    from instrument_versions where instrument_id = p_instrument;
  insert into instrument_versions (instrument_id, version_label, status, created_by, change_note,
                                   view_period_days, allow_read_aloud, fixed_text_size, show_trend, adaptive)
  values (p_instrument, v_label, 'draft', auth.uid(), nullif(left(btrim(coalesce(p_change_note, '')), 1000), ''),
          coalesce(src.view_period_days, 7), coalesce(src.allow_read_aloud, true), coalesce(src.fixed_text_size, false),
          coalesce(src.show_trend, false), src.adaptive)
  returning id into v_id;
  perform p360_apply_questionnaire(v_id, coalesce(src.questionnaire - 'version' - 'date', p360_new_questionnaire_json(ins.name)));
  perform p360_log_org(ins.org_id, 'Questionnaire new version started', jsonb_build_object('instrument_id', ins.id,
    'version_id', v_id, 'version', v_label, 'copied_from', src.id));
  return v_id;
end;
$$;

revoke execute on function p360_save_adaptive(uuid, jsonb) from public, anon;
grant execute on function p360_save_adaptive(uuid, jsonb) to authenticated;
revoke execute on function p360_record_cat_score(uuid, text, numeric, numeric, numeric, text[]) from public, anon, authenticated;
grant execute on function p360_record_cat_score(uuid, text, numeric, numeric, numeric, text[]) to service_role;

commit;
