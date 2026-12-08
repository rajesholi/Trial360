-- Part 56 (docs/part55-60-plan.md, D28, D29, O7): AI pre-visit brief for site staff.
-- * p360_ai_settings: one switch per organisation (in Site360 the organisation is the site). OFF until an Investigator
--   or PI switches it on, confirming the AI provider terms (go-live gate G12). Audited.
-- * p360_brief_input(participant): the only data the AI sees. Participant code and coded answers of the last 28 days;
--   never name, email, phone, date of birth, free-text answers, staff notes or real dates (days relative to today).
-- * p360_ai_briefs: every brief with its exact input, source map, model, prompt version, who asked and when.
--   Written by the API with the service role; read by the study's site staff; can't be changed.
begin;

create table if not exists p360_ai_settings (
  org_id uuid primary key references organizations(id),
  previsit_brief boolean not null default false,
  terms_confirmed_at timestamptz,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  updated_by_email text
);
alter table p360_ai_settings enable row level security;
drop policy if exists "org staff read p360 ai settings" on p360_ai_settings;
create policy "org staff read p360 ai settings" on p360_ai_settings for select
  using (org_id in (select org_id from user_roles where user_id = auth.uid() and is_active));

create table if not exists p360_ai_briefs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  study_id uuid not null references studies(id),
  participant_id uuid not null references participants(id),
  model text not null,
  prompt_version text not null,
  input jsonb not null,
  refs jsonb not null,
  lines jsonb not null,
  dropped_lines integer not null default 0,
  requested_by uuid not null,
  requested_by_email text,
  created_at timestamptz not null default now()
);
create index if not exists p360_ai_briefs_participant on p360_ai_briefs (participant_id, created_at desc);
alter table p360_ai_briefs enable row level security;
drop policy if exists "study staff read p360 ai briefs" on p360_ai_briefs;
create policy "study staff read p360 ai briefs" on p360_ai_briefs for select using (p360_staff_can(participant_id));

drop trigger if exists p360_ai_briefs_append_only on p360_ai_briefs;
create trigger p360_ai_briefs_append_only before update or delete on p360_ai_briefs
  for each row execute function p360_followup_guard();

-- ── Settings ──────────────────────────────────────────────────────────────────────────────────────────────────────
create or replace function p360_ai_setting(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not exists (select 1 from user_roles where user_id = auth.uid() and org_id = p_org and is_active) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  return coalesce((select jsonb_build_object('on', s.previsit_brief, 'terms_confirmed_at', s.terms_confirmed_at,
                                             'updated_at', s.updated_at, 'updated_by', s.updated_by_email)
                   from p360_ai_settings s where s.org_id = p_org), jsonb_build_object('on', false))
         || jsonb_build_object('can_edit', p360_library_can_publish(p_org));
end;
$$;

create or replace function p360_set_ai_setting(p_org uuid, p_on boolean, p_terms_confirmed boolean, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_old boolean;
begin
  if not p360_library_can_publish(p_org) then raise exception 'forbidden_ai_setting' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required' using errcode = 'P0001'; end if;
  if p_on and not coalesce(p_terms_confirmed, false) then raise exception 'terms_not_confirmed' using errcode = 'P0001'; end if;
  select previsit_brief into v_old from p360_ai_settings where org_id = p_org;
  insert into p360_ai_settings (org_id, previsit_brief, terms_confirmed_at, updated_at, updated_by, updated_by_email)
  values (p_org, p_on, case when p_on then now() end, now(), auth.uid(), jwt_email())
  on conflict (org_id) do update set previsit_brief = excluded.previsit_brief,
    terms_confirmed_at = case when excluded.previsit_brief then now() else p360_ai_settings.terms_confirmed_at end,
    updated_at = now(), updated_by = auth.uid(), updated_by_email = jwt_email();
  perform p360_log_org(p_org, case when p_on then 'ai_brief_on' else 'ai_brief_off' end,
    jsonb_build_object('from', coalesce(v_old, false), 'to', p_on, 'reason', trim(p_reason), 'terms_confirmed', coalesce(p_terms_confirmed, false)));
end;
$$;

-- ── What the AI may see ───────────────────────────────────────────────────────────────────────────────────────────
-- Returns {input, refs}. input: what is sent (codes, coded answers, relative days). refs: source id -> record, kept
-- with the brief so every line links to the entry it came from; never sent.
create or replace function p360_brief_input(p_participant uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  p participants;
  v_windows jsonb := '[]';
  v_alerts jsonb := '[]';
  v_refs jsonb := '{}';
  v_risk jsonb;
  r record;
  n integer := 0;
  m integer := 0;
  v_answers jsonb;
begin
  if auth.uid() is null or not p360_staff_can(p_participant) then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into p from participants where id = p_participant;
  if not coalesce((select previsit_brief from p360_ai_settings where org_id = p.org_id), false) then
    raise exception 'ai_off' using errcode = 'P0001';
  end if;

  for r in
    select a.id, a.status, a.window_start, a.window_end, coalesce(i.name, 'Questionnaire') as questionnaire,
      (select x.id from participant_responses x where x.activity_id = a.id order by x.received_at_server limit 1) as response_id,
      f.reason as fu_reason, f.contact_method as fu_method
    from participant_activities a
    left join instrument_versions v on v.id = a.instrument_version_id
    left join instruments i on i.id = v.instrument_id
    left join p360_followups f on f.activity_id = a.id
    where a.participant_id = p.id and a.window_start >= now() - interval '28 days' and a.window_start <= now() + interval '7 days'
    order by a.window_start
  loop
    n := n + 1;
    v_answers := null;
    if r.response_id is not null then
      select jsonb_agg(jsonb_build_object(
          'question', it.label_en,
          'answer', case
            when it.item_type in ('string', 'text') then to_jsonb('[free text, not sent]'::text)
            when it.item_type = 'choice' then coalesce(
              (select to_jsonb(o ->> 'en') from jsonb_array_elements(coalesce(it.options_json, '[]')) o
               where o ->> 'code' = ea.value #>> '{}' limit 1), ea.value)
            else ea.value end)
        order by it.item_order)
      into v_answers
      from jsonb_each(p360_effective_answers(r.response_id)) ea
      join instrument_items it on it.instrument_version_id = (select instrument_version_id from participant_responses where id = r.response_id)
        and it.link_id = ea.key;
    end if;
    v_windows := v_windows || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'ref', 'W' || n,
      'questionnaire', r.questionnaire,
      'day', round(extract(epoch from (r.window_start - now())) / 86400.0)::int,
      'status', case when r.status in ('scheduled', 'due') and r.window_end < now() then 'closed' else r.status end,
      'answers', v_answers,
      'corrections', (select count(*) from participant_response_corrections c where c.original_response_id = r.response_id),
      'missed_reason', r.fu_reason,
      'contact_method', r.fu_method)));
    v_refs := v_refs || jsonb_build_object('W' || n, jsonb_build_object('kind', 'window', 'id', r.id, 'window_start', r.window_start));
  end loop;

  for r in
    select x.id, x.label, x.level, x.created_at, x.acknowledged_at, x.closed_at, x.outcome
    from p360_alerts x where x.participant_id = p.id and x.created_at >= now() - interval '28 days' order by x.created_at
  loop
    m := m + 1;
    v_alerts := v_alerts || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'ref', 'A' || m, 'rule', r.label, 'level', r.level,
      'day', round(extract(epoch from (r.created_at - now())) / 86400.0)::int,
      'state', case when r.closed_at is not null then 'closed' when r.acknowledged_at is not null then 'acknowledged' else 'open' end,
      'outcome', r.outcome)));
    v_refs := v_refs || jsonb_build_object('A' || m, jsonb_build_object('kind', 'alert', 'id', r.id, 'created_at', r.created_at));
  end loop;

  select coalesce(jsonb_agg(x ->> 'text'), '[]') into v_risk
  from p360_risk(p.study_id) k, jsonb_array_elements(k.reasons) x where k.participant_id = p.id;

  return jsonb_build_object(
    'input', jsonb_build_object(
      'participant_code', p.participant_code,
      'taking_part', p360_participant_taking_part(p.status),
      'days_in_study', case when p.enrolled_at is null then null else (now()::date - p.enrolled_at::date) end,
      'missed_in_a_row', (select streak from p360_missed_streak(p.id)),
      'risk_reasons', v_risk,
      'windows', v_windows,
      'alerts', v_alerts),
    'refs', v_refs,
    'org_id', p.org_id, 'study_id', p.study_id);
end;
$$;

revoke execute on function p360_ai_setting(uuid) from public, anon;
revoke execute on function p360_set_ai_setting(uuid, boolean, boolean, text) from public, anon;
revoke execute on function p360_brief_input(uuid) from public, anon;
grant execute on function p360_ai_setting(uuid) to authenticated;
grant execute on function p360_set_ai_setting(uuid, boolean, boolean, text) to authenticated;
grant execute on function p360_brief_input(uuid) to authenticated;

commit;
