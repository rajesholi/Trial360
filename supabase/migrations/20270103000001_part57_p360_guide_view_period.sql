-- Part 57 (docs/part55-60-plan.md): first sign-in guide, and participant settings per questionnaire version.
-- * instrument_versions: view_period_days (D13: how long participants see their past answers, 0 to 90, default 7),
--   and the Part 59 settings allow_read_aloud (D34, default on), fixed_text_size (D22, default off) and show_trend
--   (default off). Set on drafts only; frozen on publish by the existing p360_version_guard; copied to a new version.
-- * p360_accounts.guide_done_at: the participant finished or skipped the first sign-in guide (audited).
-- * p360_my_entries: only entries inside each questionnaire's view period.
begin;

alter table instrument_versions add column if not exists view_period_days integer not null default 7;
alter table instrument_versions add column if not exists allow_read_aloud boolean not null default true;
alter table instrument_versions add column if not exists fixed_text_size boolean not null default false;
alter table instrument_versions add column if not exists show_trend boolean not null default false;
alter table instrument_versions drop constraint if exists instrument_versions_view_period_check;
alter table instrument_versions add constraint instrument_versions_view_period_check check (view_period_days between 0 and 90);

alter table p360_accounts add column if not exists guide_done_at timestamptz;

-- ── Library: participant settings of a draft version ──────────────────────────────────────────────────────────────
create or replace function p360_save_version_settings(p_version uuid, p_view_period_days integer, p_allow_read_aloud boolean,
  p_fixed_text_size boolean, p_show_trend boolean) returns void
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
  if coalesce(p_view_period_days, -1) not between 0 and 90 then raise exception 'bad_view_period' using errcode = 'P0001'; end if;
  update instrument_versions set view_period_days = p_view_period_days, allow_read_aloud = coalesce(p_allow_read_aloud, true),
    fixed_text_size = coalesce(p_fixed_text_size, false), show_trend = coalesce(p_show_trend, false), updated_at = now()
  where id = p_version;
  perform p360_log_org(ins.org_id, 'Questionnaire participant settings saved', jsonb_build_object('instrument_id', ins.id,
    'version_id', v.id, 'version', v.version_label,
    'from', jsonb_build_object('view_period_days', v.view_period_days, 'allow_read_aloud', v.allow_read_aloud, 'fixed_text_size', v.fixed_text_size, 'show_trend', v.show_trend),
    'to', jsonb_build_object('view_period_days', p_view_period_days, 'allow_read_aloud', coalesce(p_allow_read_aloud, true),
                             'fixed_text_size', coalesce(p_fixed_text_size, false), 'show_trend', coalesce(p_show_trend, false))));
end;
$$;

-- Same as Part 46, plus copying the participant settings of the version it starts from.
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
                                   view_period_days, allow_read_aloud, fixed_text_size, show_trend)
  values (p_instrument, v_label, 'draft', auth.uid(), nullif(left(btrim(coalesce(p_change_note, '')), 1000), ''),
          coalesce(src.view_period_days, 7), coalesce(src.allow_read_aloud, true), coalesce(src.fixed_text_size, false), coalesce(src.show_trend, false))
  returning id into v_id;
  perform p360_apply_questionnaire(v_id, coalesce(src.questionnaire - 'version' - 'date', p360_new_questionnaire_json(ins.name)));
  perform p360_log_org(ins.org_id, 'Questionnaire new version started', jsonb_build_object('instrument_id', ins.id,
    'version_id', v_id, 'version', v_label, 'copied_from', src.id));
  return v_id;
end;
$$;

-- ── Participant: first sign-in guide ──────────────────────────────────────────────────────────────────────────────
create or replace function p360_guide_done(p_skipped boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare
  a p360_accounts;
begin
  select * into a from p360_accounts where participant_id in (select participant_self_ids()) and status = 'active' limit 1;
  if a.participant_id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  if a.guide_done_at is not null then return; end if;
  update p360_accounts set guide_done_at = now() where participant_id = a.participant_id;
  perform p360_log(a.participant_id, case when coalesce(p_skipped, false) then 'guide_skipped' else 'guide_done' end,
                   'participant', '{}'::jsonb, auth.uid(), jwt_email());
end;
$$;

-- Same as Part 45, plus whether the first sign-in guide is done.
create or replace function p360_me()
returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', p.id, 'participant_code', p.participant_code, 'full_name', p.full_name, 'status', p.status,
    'language', coalesce(p.language_preference, 'en'), 'enrolled_at', p.enrolled_at,
    'guide_done', exists (select 1 from p360_accounts c where c.participant_id = p.id and c.guide_done_at is not null),
    'study', jsonb_build_object('study_id', s.study_id, 'sponsor', s.sponsor, 'protocol', s.protocol))
  from participants p
  left join studies s on s.id = p.study_id
  where p.id in (select participant_self_ids())
  order by p.enrolled_at desc nulls last
  limit 1
$$;

-- Same as Part 51, but only entries inside the questionnaire version's view period (D13), with the trend setting.
create or replace function p360_my_entries() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'response_id', r.id, 'activity_id', r.activity_id, 'questionnaire', coalesce(i.name, 'Questionnaire'),
    'instrument_version_id', r.instrument_version_id, 'view_period_days', v.view_period_days, 'show_trend', v.show_trend,
    'received_at', r.received_at_server, 'answers_in_force', p360_effective_answers(r.id),
    'can_report', now() <= r.received_at_server + make_interval(days => p360_correction_days(p.study_id))
                  and not exists (select 1 from participant_response_corrections c where c.original_response_id = r.id and c.review_state = 'pending'),
    'corrections', coalesce((select jsonb_agg(jsonb_build_object('state', c.review_state, 'changes', c.changes, 'created_at', c.created_at,
                     'decided_at', c.decided_at) order by c.created_at)
                   from participant_response_corrections c where c.original_response_id = r.id), '[]'::jsonb),
    'items', (select jsonb_agg(jsonb_build_object('link_id', it.link_id, 'en', it.label_en, 'es', it.label_es, 'type', it.item_type,
                     'options', it.options_json, 'min', it.min_value, 'max', it.max_value) order by it.item_order)
              from instrument_items it where it.instrument_version_id = r.instrument_version_id and it.item_type <> 'display')
  ) order by r.received_at_server desc), '[]'::jsonb)
  from participant_responses r
  join participants p on p.id = r.participant_id
  join instrument_versions v on v.id = r.instrument_version_id
  left join instruments i on i.id = v.instrument_id
  where r.participant_id in (select participant_self_ids())
    and v.view_period_days > 0
    and r.received_at_server > now() - make_interval(days => v.view_period_days)
$$;

revoke execute on function p360_save_version_settings(uuid, integer, boolean, boolean, boolean) from public, anon;
revoke execute on function p360_guide_done(boolean) from public, anon;
grant execute on function p360_save_version_settings(uuid, integer, boolean, boolean, boolean) to authenticated;
grant execute on function p360_guide_done(boolean) to authenticated;

commit;
