-- Part 46 (docs/part46-plan.md): Participant360 questionnaire library.
-- * A questionnaire version's master copy is FHIR R4 Questionnaire JSON (instrument_versions.questionnaire), limited to
--   the subset in P46-2. instrument_items is rebuilt from it by p360_apply_questionnaire on every save.
-- * Versions: draft -> published -> retired (or draft -> discarded). Published and retired versions and their items
--   are frozen by triggers; only "published -> retired" may change a frozen row.
-- * Site Coordinator / Investigator / PI build drafts; only Investigator / PI (user_roles stores a PI as either) publish
--   and retire. Every change is written to p360_audit_trail (organisation-level entries have no participant).
-- * Answers are keyed by question id (linkId). p360_check_answers applies "only ask if" (enableWhen), required,
--   type, choice and range rules; p360_submit_response uses it. Same rules as lib/p360/questionnaire.ts.
-- * The old "org isolation" ALL policy on instruments allowed direct browser writes and hard deletes; it is replaced
--   by read-only policies. All writes go through the functions below.
-- Participant360 tables only (agent-isolation rule).

-- ── Columns ───────────────────────────────────────────────────────────────────────────────────────────────────────
alter table instruments
  add column if not exists copyright_owner text,
  add column if not exists licence_ref text,
  add column if not exists licence_expires date,
  add column if not exists languages text[] not null default array['en'],
  add column if not exists estimated_minutes integer,
  add column if not exists kind text not null default 'scheduled',
  add column if not exists updated_at timestamptz,
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by_id uuid,
  add column if not exists deletion_reason text;
alter table instruments drop constraint if exists instruments_kind_check;
alter table instruments add constraint instruments_kind_check check (kind in ('scheduled', 'event'));
alter table instruments drop constraint if exists instruments_minutes_check;
alter table instruments add constraint instruments_minutes_check check (estimated_minutes is null or estimated_minutes between 1 and 240);

alter table instrument_versions
  add column if not exists status text not null default 'draft',
  add column if not exists questionnaire jsonb,
  add column if not exists content_hash text,
  add column if not exists change_note text,
  add column if not exists created_by uuid,
  add column if not exists updated_at timestamptz,
  add column if not exists publish_reason text,
  add column if not exists retired_at timestamptz,
  add column if not exists retired_by uuid,
  add column if not exists retire_reason text,
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by_id uuid,
  add column if not exists deletion_reason text;
alter table instrument_versions drop constraint if exists instrument_versions_status_check;
alter table instrument_versions add constraint instrument_versions_status_check
  check (status in ('draft', 'published', 'retired', 'discarded'));
create unique index if not exists instrument_versions_one_draft
  on instrument_versions (instrument_id) where status = 'draft';

alter table instrument_items
  add column if not exists link_id text,
  add column if not exists enable_when jsonb,
  add column if not exists enable_behavior text,
  add column if not exists item_control text,
  add column if not exists answer_codes text[],
  add column if not exists group_link_id text;
create index if not exists instrument_items_version_order on instrument_items (instrument_version_id, item_order);

-- Versions made before this part (DEV test rows only; PROD has none) have no FHIR copy: retire them.
update instrument_versions set status = 'retired', retired_at = now(),
  retire_reason = 'Created before the questionnaire library (Part 46)'
where questionnaire is null and status = 'draft' and exists (select 1 from instrument_items i where i.instrument_version_id = instrument_versions.id);
update instrument_versions set status = 'retired', retired_at = now(),
  retire_reason = 'Created before the questionnaire library (Part 46)'
where questionnaire is null and status = 'draft' and published_at is not null;

-- ── Who may act ───────────────────────────────────────────────────────────────────────────────────────────────────
create or replace function p360_library_can_edit(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and exists (
    select 1 from user_roles ur where ur.user_id = auth.uid() and ur.org_id = p_org and ur.is_active
      and ur.role in ('Site Coordinator', 'Investigator', 'PI'))
$$;

create or replace function p360_library_can_publish(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and exists (
    select 1 from user_roles ur where ur.user_id = auth.uid() and ur.org_id = p_org and ur.is_active
      and ur.role in ('Investigator', 'PI'))
$$;

-- Organisation-level audit entry (library actions have no participant). Internal: no grants.
create or replace function p360_log_org(p_org uuid, p_action text, p_detail jsonb default '{}'::jsonb)
returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into p360_audit_trail (org_id, action, actor_type, actor_id, actor_email, detail, sequence_no, prev_hash, record_hash)
  values (p_org, p_action, case when auth.uid() is null then 'system' else 'staff' end, auth.uid(), jwt_email(),
          coalesce(p_detail, '{}'::jsonb), 0, '', '');
end;
$$;

-- ── FHIR subset: read and check a Questionnaire ───────────────────────────────────────────────────────────────────
create or replace function p360_q_ext(p_elem jsonb, p_url text) returns jsonb
language sql immutable set search_path = public as $$
  select e from jsonb_array_elements(coalesce(p_elem -> 'extension', '[]'::jsonb)) e where e ->> 'url' = p_url limit 1
$$;

-- Text in another language from the FHIR translation extension on a "_text" / "_display" element.
create or replace function p360_q_translation(p_elem jsonb, p_lang text) returns text
language sql immutable set search_path = public as $$
  select (select c ->> 'valueString' from jsonb_array_elements(e -> 'extension') c where c ->> 'url' = 'content' limit 1)
  from jsonb_array_elements(coalesce(p_elem -> 'extension', '[]'::jsonb)) e
  where e ->> 'url' = 'http://hl7.org/fhir/StructureDefinition/translation'
    and exists (select 1 from jsonb_array_elements(e -> 'extension') l where l ->> 'url' = 'lang' and l ->> 'valueCode' = p_lang)
  limit 1
$$;

create or replace function p360_q_bad(p_detail text) returns void
language plpgsql volatile as $$
begin
  raise exception 'bad_questionnaire' using errcode = 'P0001', detail = p_detail;
end;
$$;

-- One item → its normalised form. p_known: ids of the items before it (enableWhen may only point backwards).
create or replace function p360_q_item(p_item jsonb, p_group text, p_known text[], p_order integer) returns jsonb
language plpgsql immutable set search_path = public as $$
declare
  v_id text := p_item ->> 'linkId';
  v_type text := p_item ->> 'type';
  v_text text := btrim(coalesce(p_item ->> 'text', ''));
  v_min jsonb; v_max jsonb; v_ctl text;
  v_opts jsonb := '[]'::jsonb; v_codes text[] := '{}';
  v_conds jsonb := '[]'::jsonb;
  o jsonb; c jsonb; v_code text; v_ans jsonb; v_key text;
begin
  if jsonb_typeof(p_item) is distinct from 'object' then perform p360_q_bad('Every question must be an object'); end if;
  if v_id is null or v_id !~ '^[A-Za-z0-9._-]{1,64}$' then
    perform p360_q_bad(format('Question id "%s" must be 1 to 64 letters, numbers, dots, dashes or underscores', coalesce(v_id, '')));
  end if;
  if v_id = any(p_known) then perform p360_q_bad(format('Question id "%s" is used twice', v_id)); end if;
  if v_type is null or v_type not in ('integer', 'decimal', 'boolean', 'choice', 'string', 'text', 'display', 'group') then
    perform p360_q_bad(format('Question "%s": type "%s" is not supported', v_id, coalesce(v_type, '')));
  end if;
  if v_type <> 'group' and v_text = '' then perform p360_q_bad(format('Question "%s" has no text', v_id)); end if;
  if length(v_text) > 2000 then perform p360_q_bad(format('Question "%s": text is longer than 2000 characters', v_id)); end if;
  if coalesce((p_item ->> 'repeats')::boolean, false) then perform p360_q_bad(format('Question "%s": repeating answers are not supported', v_id)); end if;
  if p_item ? 'answerValueSet' then perform p360_q_bad(format('Question "%s": answer lists from a value set are not supported', v_id)); end if;
  if p_item ? 'initial' then perform p360_q_bad(format('Question "%s": pre-filled answers are not allowed', v_id)); end if;
  if v_type = 'group' and p_group is not null then perform p360_q_bad(format('Group "%s": groups inside groups are not supported', v_id)); end if;
  if v_type <> 'group' and p_item ? 'item' then perform p360_q_bad(format('Question "%s": only groups can contain questions', v_id)); end if;

  v_min := p360_q_ext(p_item, 'http://hl7.org/fhir/StructureDefinition/minValue');
  v_max := p360_q_ext(p_item, 'http://hl7.org/fhir/StructureDefinition/maxValue');
  v_min := coalesce(v_min -> 'valueInteger', v_min -> 'valueDecimal');
  v_max := coalesce(v_max -> 'valueInteger', v_max -> 'valueDecimal');
  if (v_min is not null or v_max is not null) and v_type not in ('integer', 'decimal') then
    perform p360_q_bad(format('Question "%s": a range is only allowed on number questions', v_id));
  end if;
  if v_min is not null and v_max is not null and (v_min #>> '{}')::numeric > (v_max #>> '{}')::numeric then
    perform p360_q_bad(format('Question "%s": the lowest value is above the highest value', v_id));
  end if;
  v_ctl := p360_q_ext(p_item, 'http://hl7.org/fhir/StructureDefinition/questionnaire-itemControl')
             -> 'valueCodeableConcept' -> 'coding' -> 0 ->> 'code';
  if v_ctl is not null and not (v_ctl = 'slider' and v_type = 'integer' and v_min is not null and v_max is not null) then
    v_ctl := null;  -- other display hints are ignored; only an integer slider with a range is used
  end if;

  if v_type = 'choice' then
    if jsonb_typeof(p_item -> 'answerOption') is distinct from 'array' or jsonb_array_length(p_item -> 'answerOption') = 0 then
      perform p360_q_bad(format('Question "%s": a choice question needs answer choices', v_id));
    end if;
    for o in select value from jsonb_array_elements(p_item -> 'answerOption') loop
      v_code := o -> 'valueCoding' ->> 'code';
      if v_code is null or btrim(v_code) = '' then perform p360_q_bad(format('Question "%s": every answer choice needs a code', v_id)); end if;
      if v_code = any(v_codes) then perform p360_q_bad(format('Question "%s": answer code "%s" is used twice', v_id, v_code)); end if;
      if o ? 'initialSelected' then perform p360_q_bad(format('Question "%s": pre-selected answers are not allowed', v_id)); end if;
      v_codes := v_codes || v_code;
      v_opts := v_opts || jsonb_build_object('code', v_code,
        'en', coalesce(nullif(btrim(o -> 'valueCoding' ->> 'display'), ''), v_code),
        'es', p360_q_translation(o -> 'valueCoding' -> '_display', 'es'));
    end loop;
  elsif p_item ? 'answerOption' then
    perform p360_q_bad(format('Question "%s": only choice questions can have answer choices', v_id));
  end if;

  if p_item ? 'enableWhen' then
    if jsonb_typeof(p_item -> 'enableWhen') <> 'array' then perform p360_q_bad(format('Question "%s": "only ask if" must be a list', v_id)); end if;
    for c in select value from jsonb_array_elements(p_item -> 'enableWhen') loop
      if not ((c ->> 'question') = any(p_known)) then
        perform p360_q_bad(format('Question "%s": "only ask if" must refer to an earlier question', v_id));
      end if;
      if coalesce(c ->> 'operator', '') not in ('exists', '=', '!=', '>', '<', '>=', '<=') then
        perform p360_q_bad(format('Question "%s": condition "%s" is not supported', v_id, coalesce(c ->> 'operator', '')));
      end if;
      select k into v_key from jsonb_object_keys(c) k where k like 'answer%' limit 1;
      v_ans := case v_key
        when 'answerCoding' then to_jsonb(c -> 'answerCoding' ->> 'code')
        when 'answerBoolean' then c -> 'answerBoolean'
        when 'answerInteger' then c -> 'answerInteger'
        when 'answerDecimal' then c -> 'answerDecimal'
        when 'answerString' then c -> 'answerString'
        else null end;
      if v_ans is null or v_ans = 'null'::jsonb then
        perform p360_q_bad(format('Question "%s": a condition has no supported answer value', v_id));
      end if;
      if c ->> 'operator' = 'exists' and jsonb_typeof(v_ans) <> 'boolean' then
        perform p360_q_bad(format('Question "%s": an "answered" condition needs true or false', v_id));
      end if;
      if c ->> 'operator' in ('>', '<', '>=', '<=') and jsonb_typeof(v_ans) <> 'number' then
        perform p360_q_bad(format('Question "%s": greater/less conditions need a number', v_id));
      end if;
      v_conds := v_conds || jsonb_build_object('question', c ->> 'question', 'operator', c ->> 'operator', 'answer', v_ans);
    end loop;
  end if;
  if coalesce(p_item ->> 'enableBehavior', 'all') not in ('all', 'any') then
    perform p360_q_bad(format('Question "%s": enableBehavior must be all or any', v_id));
  end if;

  return jsonb_build_object(
    'link_id', v_id, 'order', p_order, 'type', v_type, 'group', p_group,
    'en', v_text, 'es', p360_q_translation(p_item -> '_text', 'es'),
    'required', v_type not in ('display', 'group') and coalesce((p_item ->> 'required')::boolean, false),
    'min', v_min, 'max', v_max, 'control', v_ctl,
    'options', case when v_type = 'choice' then v_opts end,
    'codes', case when v_type = 'choice' then to_jsonb(v_codes) end,
    'enable_when', case when jsonb_array_length(v_conds) > 0 then v_conds end,
    'enable_behavior', case when jsonb_array_length(v_conds) > 1 then coalesce(p_item ->> 'enableBehavior', 'all') end);
end;
$$;

-- Whole Questionnaire → ordered list of normalised items (groups before their questions). Refuses anything outside
-- the subset with 'bad_questionnaire' and a plain-English detail.
create or replace function p360_parse_questionnaire(p_q jsonb) returns jsonb
language plpgsql immutable set search_path = public as $$
declare
  v_out jsonb := '[]'::jsonb;
  v_known text[] := '{}';
  v_n integer := 0;
  t jsonb; ch jsonb; v_norm jsonb;
begin
  if p_q is null or jsonb_typeof(p_q) <> 'object' or p_q ->> 'resourceType' is distinct from 'Questionnaire' then
    perform p360_q_bad('This is not a FHIR Questionnaire');
  end if;
  if p_q ? 'item' and jsonb_typeof(p_q -> 'item') <> 'array' then perform p360_q_bad('"item" must be a list'); end if;
  if length(p_q::text) > 500000 then perform p360_q_bad('The questionnaire is too large'); end if;
  for t in select value from jsonb_array_elements(coalesce(p_q -> 'item', '[]'::jsonb)) loop
    v_n := v_n + 1;
    v_norm := p360_q_item(t, null, v_known, v_n);
    v_out := v_out || jsonb_build_array(v_norm);
    v_known := v_known || (t ->> 'linkId');
    if t ->> 'type' = 'group' then
      if jsonb_typeof(t -> 'item') is distinct from 'array' or jsonb_array_length(t -> 'item') = 0 then
        perform p360_q_bad(format('Group "%s" has no questions', t ->> 'linkId'));
      end if;
      for ch in select value from jsonb_array_elements(t -> 'item') loop
        v_n := v_n + 1;
        v_out := v_out || jsonb_build_array(p360_q_item(ch, t ->> 'linkId', v_known, v_n));
        v_known := v_known || (ch ->> 'linkId');
      end loop;
    end if;
  end loop;
  if v_n > 200 then perform p360_q_bad('A questionnaire can have at most 200 questions'); end if;
  return v_out;
end;
$$;

-- One "only ask if" condition. a = the (effective) answer, or null when unanswered or hidden.
create or replace function p360_q_condition(a jsonb, op text, e jsonb) returns boolean
language sql immutable set search_path = public as $$
  select case
    when op = 'exists' then (a is not null) = coalesce((e #>> '{}')::boolean, true)
    when a is null then op = '!='
    when op = '=' then a = e
    when op = '!=' then a <> e
    when jsonb_typeof(a) <> 'number' or jsonb_typeof(e) <> 'number' then false
    when op = '>' then (a #>> '{}')::numeric > (e #>> '{}')::numeric
    when op = '<' then (a #>> '{}')::numeric < (e #>> '{}')::numeric
    when op = '>=' then (a #>> '{}')::numeric >= (e #>> '{}')::numeric
    when op = '<=' then (a #>> '{}')::numeric <= (e #>> '{}')::numeric
    else false end
$$;

-- ── Save a questionnaire into a draft version (rebuilds instrument_items) ─────────────────────────────────────────
-- Internal (no grant to browsers): called by p360_save_draft, and by service-role test fixtures.
create or replace function p360_apply_questionnaire(p_version uuid, p_q jsonb) returns integer
language plpgsql security definer set search_path = public, extensions as $$
declare
  v instrument_versions;
  v_items jsonb;
  i jsonb;
  v_q jsonb;
begin
  select * into v from instrument_versions where id = p_version for update;
  if v.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  if v.status <> 'draft' then raise exception 'version_frozen' using errcode = 'P0001'; end if;
  v_items := p360_parse_questionnaire(p_q);
  v_q := p_q || jsonb_build_object('status', 'draft');
  delete from instrument_items where instrument_version_id = p_version;
  for i in select value from jsonb_array_elements(v_items) loop
    insert into instrument_items (instrument_version_id, item_order, item_type, label_en, label_es, required, min_value,
      max_value, options_json, link_id, enable_when, enable_behavior, item_control, answer_codes, group_link_id)
    values (p_version, (i ->> 'order')::integer, i ->> 'type', i ->> 'en', i ->> 'es', (i ->> 'required')::boolean,
      (i ->> 'min')::numeric, (i ->> 'max')::numeric, nullif(i -> 'options', 'null'::jsonb), i ->> 'link_id',
      nullif(i -> 'enable_when', 'null'::jsonb),
      i ->> 'enable_behavior', i ->> 'control',
      case when i -> 'codes' is null or i -> 'codes' = 'null'::jsonb then null
           else array(select jsonb_array_elements_text(i -> 'codes')) end,
      i ->> 'group');
  end loop;
  update instrument_versions set questionnaire = v_q, content_hash = encode(digest(v_q::text, 'sha256'), 'hex'),
    updated_at = now() where id = p_version;
  return jsonb_array_length(v_items);
end;
$$;

-- ── Answer checks (same rules as lib/p360/questionnaire.ts checkAnswers) ──────────────────────────────────────────
create or replace function p360_check_answers(p_version uuid, p_payload jsonb) returns void
language plpgsql stable security definer set search_path = public as $$
declare
  it record;
  v jsonb;
  v_eff jsonb := '{}'::jsonb;
  v_off_groups text[] := '{}';
  v_on boolean; v_all boolean; v_any boolean; v_res boolean;
  c jsonb;
  k text;
begin
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then raise exception 'bad_payload' using errcode = 'P0001'; end if;
  for k in select jsonb_object_keys(p_payload) loop
    if not exists (select 1 from instrument_items where instrument_version_id = p_version and link_id = k
                   and item_type not in ('display', 'group')) then
      raise exception 'bad_payload' using errcode = 'P0001';
    end if;
  end loop;

  for it in select link_id, item_type, label_en, required, min_value, max_value, answer_codes, enable_when,
                   enable_behavior, group_link_id
            from instrument_items where instrument_version_id = p_version and link_id is not null order by item_order loop
    v_on := not (it.group_link_id is not null and it.group_link_id = any(v_off_groups));
    if v_on and jsonb_typeof(it.enable_when) = 'array' and jsonb_array_length(it.enable_when) > 0 then
      v_all := true; v_any := false;
      for c in select value from jsonb_array_elements(it.enable_when) loop
        v_res := p360_q_condition(v_eff -> (c ->> 'question'), c ->> 'operator', c -> 'answer');
        v_all := v_all and v_res; v_any := v_any or v_res;
      end loop;
      v_on := case when coalesce(it.enable_behavior, 'all') = 'any' then v_any else v_all end;
    end if;
    if it.item_type = 'group' then
      if not v_on then v_off_groups := v_off_groups || it.link_id; end if;
      continue;
    end if;
    if it.item_type = 'display' then continue; end if;

    v := p_payload -> it.link_id;
    if v = 'null'::jsonb or v = '""'::jsonb then v := null; end if;
    if not v_on then
      if v is not null then raise exception 'answer_not_expected' using errcode = 'P0001', detail = it.label_en; end if;
      continue;
    end if;
    if v is null then
      if coalesce(it.required, false) then raise exception 'missing_answer' using errcode = 'P0001', detail = it.label_en; end if;
      continue;
    end if;
    if (it.item_type = 'integer' and (jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric <> trunc((v #>> '{}')::numeric)))
       or (it.item_type = 'decimal' and jsonb_typeof(v) <> 'number')
       or (it.item_type = 'boolean' and jsonb_typeof(v) <> 'boolean')
       or (it.item_type = 'choice' and (jsonb_typeof(v) <> 'string' or not ((v #>> '{}') = any(coalesce(it.answer_codes, '{}')))))
       or (it.item_type in ('string', 'text') and (jsonb_typeof(v) <> 'string' or length(v #>> '{}') > 4000)) then
      raise exception 'bad_answer' using errcode = 'P0001', detail = it.label_en;
    end if;
    if jsonb_typeof(v) = 'number'
       and ((it.min_value is not null and (v #>> '{}')::numeric < it.min_value)
         or (it.max_value is not null and (v #>> '{}')::numeric > it.max_value)) then
      raise exception 'out_of_range' using errcode = 'P0001', detail = it.label_en;
    end if;
    v_eff := v_eff || jsonb_build_object(it.link_id, v);
  end loop;
end;
$$;

-- ── Freeze: published / retired versions and their questions can't change ────────────────────────────────────────
create or replace function p360_version_guard() returns trigger
language plpgsql set search_path = public as $$
declare
  v_keep text[] := array['status', 'retired_at', 'retired_by', 'retire_reason'];
begin
  if tg_op = 'DELETE' then
    if auth.uid() is null then return old; end if;  -- service role cleanup only (tests); users discard (soft delete)
    raise exception 'version_frozen' using errcode = 'P0001';
  end if;
  if old.status = 'draft' then
    if new.status not in ('draft', 'published', 'discarded') then raise exception 'version_frozen' using errcode = 'P0001'; end if;
    return new;
  end if;
  if old.status = 'published' and new.status = 'retired'
     and (to_jsonb(new) - v_keep) = (to_jsonb(old) - v_keep) then
    return new;
  end if;
  raise exception 'version_frozen' using errcode = 'P0001';
end;
$$;

drop trigger if exists p360_version_guard on instrument_versions;
create trigger p360_version_guard before update or delete on instrument_versions
  for each row execute function p360_version_guard();

create or replace function p360_item_guard() returns trigger
language plpgsql set search_path = public as $$
declare
  v_status text;
begin
  if tg_op = 'DELETE' and auth.uid() is null then return old; end if;  -- service role cleanup only (tests)
  select status into v_status from instrument_versions
    where id = case when tg_op = 'DELETE' then old.instrument_version_id else new.instrument_version_id end;
  if tg_op = 'UPDATE' and old.instrument_version_id is distinct from new.instrument_version_id then
    raise exception 'version_frozen' using errcode = 'P0001';
  end if;
  if v_status is distinct from 'draft' then raise exception 'version_frozen' using errcode = 'P0001'; end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

drop trigger if exists p360_item_guard on instrument_items;
create trigger p360_item_guard before insert or update or delete on instrument_items
  for each row execute function p360_item_guard();

create or replace function p360_instrument_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.uid() is null then return old; end if;  -- service role cleanup only (tests)
  raise exception 'Questionnaires are never deleted; discard the draft instead' using errcode = 'P0001';
end;
$$;

drop trigger if exists p360_instrument_guard on instruments;
create trigger p360_instrument_guard before delete on instruments
  for each row execute function p360_instrument_guard();

-- ── Library actions (staff) ───────────────────────────────────────────────────────────────────────────────────────
create or replace function p360_new_questionnaire_json(p_title text) returns jsonb
language sql immutable as $$
  select jsonb_build_object('resourceType', 'Questionnaire', 'status', 'draft', 'language', 'en', 'title', p_title, 'item', '[]'::jsonb)
$$;

create or replace function p360_create_instrument(
  p_org uuid, p_name text, p_description text default null, p_kind text default 'scheduled',
  p_copyright_owner text default null, p_licence_ref text default null, p_licence_expires date default null,
  p_languages text[] default array['en'], p_estimated_minutes integer default null, p_questionnaire jsonb default null)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_inst uuid;
  v_ver uuid;
  v_name text := btrim(coalesce(p_name, ''));
  v_q jsonb;
begin
  if not p360_library_can_edit(p_org) then raise exception 'forbidden' using errcode = '42501'; end if;
  if v_name = '' or length(v_name) > 200 then raise exception 'bad_name' using errcode = 'P0001'; end if;
  insert into instruments (org_id, name, description, kind, copyright_owner, licence_ref, licence_expires, languages,
                           estimated_minutes, created_by, updated_at)
  values (p_org, v_name, nullif(btrim(coalesce(p_description, '')), ''), coalesce(p_kind, 'scheduled'),
          nullif(btrim(coalesce(p_copyright_owner, '')), ''), nullif(btrim(coalesce(p_licence_ref, '')), ''), p_licence_expires,
          coalesce(p_languages, array['en']), p_estimated_minutes, auth.uid(), now())
  returning id into v_inst;
  insert into instrument_versions (instrument_id, version_label, status, created_by, change_note)
  values (v_inst, '1', 'draft', auth.uid(), case when p_questionnaire is null then 'New questionnaire' else 'Imported' end)
  returning id into v_ver;
  v_q := coalesce(p_questionnaire, p360_new_questionnaire_json(v_name));
  perform p360_apply_questionnaire(v_ver, v_q);
  perform p360_log_org(p_org, case when p_questionnaire is null then 'Questionnaire created' else 'Questionnaire imported' end,
    jsonb_build_object('instrument_id', v_inst, 'version_id', v_ver, 'name', v_name));
  return jsonb_build_object('instrument_id', v_inst, 'version_id', v_ver);
end;
$$;

create or replace function p360_update_instrument(
  p_instrument uuid, p_name text, p_description text, p_kind text, p_copyright_owner text, p_licence_ref text,
  p_licence_expires date, p_languages text[], p_estimated_minutes integer)
returns void
language plpgsql security definer set search_path = public as $$
declare
  ins instruments;
  v_name text := btrim(coalesce(p_name, ''));
begin
  select * into ins from instruments where id = p_instrument and deleted_at is null for update;
  if ins.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  if not p360_library_can_edit(ins.org_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if v_name = '' or length(v_name) > 200 then raise exception 'bad_name' using errcode = 'P0001'; end if;
  update instruments set name = v_name, description = nullif(btrim(coalesce(p_description, '')), ''),
    kind = coalesce(p_kind, 'scheduled'), copyright_owner = nullif(btrim(coalesce(p_copyright_owner, '')), ''),
    licence_ref = nullif(btrim(coalesce(p_licence_ref, '')), ''), licence_expires = p_licence_expires,
    languages = coalesce(p_languages, array['en']), estimated_minutes = p_estimated_minutes, updated_at = now()
  where id = p_instrument;
  perform p360_log_org(ins.org_id, 'Questionnaire details changed', jsonb_build_object('instrument_id', ins.id,
    'before', jsonb_build_object('name', ins.name, 'copyright_owner', ins.copyright_owner, 'licence_ref', ins.licence_ref,
      'licence_expires', ins.licence_expires, 'languages', ins.languages, 'estimated_minutes', ins.estimated_minutes, 'kind', ins.kind),
    'after', jsonb_build_object('name', v_name, 'copyright_owner', p_copyright_owner, 'licence_ref', p_licence_ref,
      'licence_expires', p_licence_expires, 'languages', p_languages, 'estimated_minutes', p_estimated_minutes, 'kind', p_kind)));
end;
$$;

create or replace function p360_save_draft(p_version uuid, p_questionnaire jsonb, p_change_note text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v instrument_versions;
  ins instruments;
  n integer;
begin
  select * into v from instrument_versions where id = p_version;
  if v.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into ins from instruments where id = v.instrument_id;
  if not p360_library_can_edit(ins.org_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  n := p360_apply_questionnaire(p_version, p_questionnaire);
  if p_change_note is not null then
    update instrument_versions set change_note = left(btrim(p_change_note), 1000) where id = p_version;
  end if;
  select * into v from instrument_versions where id = p_version;
  perform p360_log_org(ins.org_id, 'Questionnaire draft saved', jsonb_build_object('instrument_id', ins.id,
    'version_id', v.id, 'version', v.version_label, 'items', n, 'content_hash', v.content_hash));
  return jsonb_build_object('items', n, 'content_hash', v.content_hash);
end;
$$;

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
  insert into instrument_versions (instrument_id, version_label, status, created_by, change_note)
  values (p_instrument, v_label, 'draft', auth.uid(), nullif(left(btrim(coalesce(p_change_note, '')), 1000), ''))
  returning id into v_id;
  perform p360_apply_questionnaire(v_id, coalesce(src.questionnaire - 'version' - 'date', p360_new_questionnaire_json(ins.name)));
  perform p360_log_org(ins.org_id, 'Questionnaire new version started', jsonb_build_object('instrument_id', ins.id,
    'version_id', v_id, 'version', v_label, 'copied_from', src.id));
  return v_id;
end;
$$;

create or replace function p360_publish_version(p_version uuid, p_reason text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  v instrument_versions;
  ins instruments;
  v_q jsonb;
begin
  select * into v from instrument_versions where id = p_version for update;
  if v.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into ins from instruments where id = v.instrument_id;
  if not p360_library_can_publish(ins.org_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if v.status <> 'draft' then raise exception 'version_frozen' using errcode = 'P0001'; end if;
  if btrim(coalesce(p_reason, '')) = '' then raise exception 'reason_required' using errcode = 'P0001'; end if;
  if ins.copyright_owner is null then raise exception 'copyright_missing' using errcode = 'P0001'; end if;
  if ins.licence_expires is not null and ins.licence_expires < current_date then raise exception 'licence_expired' using errcode = 'P0001'; end if;
  if not exists (select 1 from instrument_items where instrument_version_id = v.id and item_type not in ('display', 'group')) then
    raise exception 'no_questions' using errcode = 'P0001';
  end if;
  if 'es' = any(ins.languages) and exists (
    select 1 from instrument_items where instrument_version_id = v.id and item_type <> 'group'
      and (label_es is null or btrim(label_es) = '')) then
    raise exception 'translation_missing' using errcode = 'P0001';
  end if;
  v_q := v.questionnaire || jsonb_build_object('status', 'active', 'version', v.version_label,
    'date', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'));
  update instrument_versions set status = 'published', questionnaire = v_q,
    content_hash = encode(digest(v_q::text, 'sha256'), 'hex'), published_at = now(), published_by = auth.uid(),
    publish_reason = left(btrim(p_reason), 1000), updated_at = now()
  where id = v.id;
  perform p360_log_org(ins.org_id, 'Questionnaire published', jsonb_build_object('instrument_id', ins.id,
    'version_id', v.id, 'version', v.version_label, 'reason', btrim(p_reason), 'content_hash', encode(digest(v_q::text, 'sha256'), 'hex')));
end;
$$;

create or replace function p360_retire_version(p_version uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v instrument_versions;
  ins instruments;
begin
  select * into v from instrument_versions where id = p_version for update;
  if v.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into ins from instruments where id = v.instrument_id;
  if not p360_library_can_publish(ins.org_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if v.status <> 'published' then raise exception 'not_published' using errcode = 'P0001'; end if;
  if btrim(coalesce(p_reason, '')) = '' then raise exception 'reason_required' using errcode = 'P0001'; end if;
  update instrument_versions set status = 'retired', retired_at = now(), retired_by = auth.uid(),
    retire_reason = left(btrim(p_reason), 1000) where id = v.id;
  perform p360_log_org(ins.org_id, 'Questionnaire retired', jsonb_build_object('instrument_id', ins.id,
    'version_id', v.id, 'version', v.version_label, 'reason', btrim(p_reason)));
end;
$$;

create or replace function p360_discard_draft(p_version uuid, p_reason text) returns void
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
  if btrim(coalesce(p_reason, '')) = '' then raise exception 'reason_required' using errcode = 'P0001'; end if;
  update instrument_versions set status = 'discarded', deleted_at = now(), deleted_by_id = auth.uid(),
    deletion_reason = left(btrim(p_reason), 1000) where id = v.id;
  -- A questionnaire whose only version is discarded leaves the library (soft delete; kept for the audit trail).
  if not exists (select 1 from instrument_versions where instrument_id = ins.id and status <> 'discarded') then
    update instruments set deleted_at = now(), deleted_by_id = auth.uid(), deletion_reason = left(btrim(p_reason), 1000)
    where id = ins.id;
  end if;
  perform p360_log_org(ins.org_id, 'Questionnaire draft discarded', jsonb_build_object('instrument_id', ins.id,
    'version_id', v.id, 'version', v.version_label, 'reason', btrim(p_reason)));
end;
$$;

-- ── Participant answers: use the shared checks ────────────────────────────────────────────────────────────────────
create or replace function p360_submit_response(
  p_activity uuid, p_payload jsonb, p_entered_at_device timestamptz,
  p_device_timezone text default null, p_timezone_offset integer default null, p_submitted_offline boolean default false)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  act participant_activities;
  p participants;
  v_status text;
  v_window text;
  v_clock text;
  v_offline boolean := coalesce(p_submitted_offline, false);
  v_device timestamptz := coalesce(p_entered_at_device, now());
  v_id uuid;
begin
  select a.* into act from participant_activities a
    where a.id = p_activity and a.participant_id in (select participant_self_ids())
    for update;
  if act.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into p from participants where id = act.participant_id;
  if lower(coalesce(p.status, '')) in ('withdrawn', 'completed', 'screen failed', 'lost to follow-up') then
    raise exception 'participation_ended' using errcode = 'P0001';
  end if;
  if act.status = 'completed' or exists (select 1 from participant_responses r where r.activity_id = act.id) then
    raise exception 'already_submitted' using errcode = 'P0001';
  end if;
  if act.status in ('missing', 'cancelled') then raise exception 'window_closed' using errcode = 'P0001'; end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then raise exception 'bad_payload' using errcode = 'P0001'; end if;
  select status into v_status from instrument_versions where id = act.instrument_version_id;
  if v_status is null or v_status not in ('published', 'retired') then raise exception 'not_found' using errcode = 'P0002'; end if;

  -- Window (server time).
  if act.window_start is not null and now() < act.window_start then
    raise exception 'not_open' using errcode = 'P0001';
  elsif act.window_end is null or now() <= act.window_end then
    v_window := 'in_window';
  elsif v_offline and v_device <= now() and v_device >= coalesce(act.window_start, '-infinity'::timestamptz)
        and v_device <= act.window_end and now() <= act.window_end + interval '72 hours' then
    v_window := 'in_window_offline';
  else
    raise exception 'window_closed' using errcode = 'P0001';
  end if;

  -- Clock check (flag, don't refuse).
  v_clock := case
    when v_device > now() + interval '5 minutes' then 'future_device_time'
    when p.enrolled_at is not null and v_device < p.enrolled_at then 'before_enrolment'
    when not v_offline and abs(extract(epoch from now() - v_device)) > 900 then 'device_clock_skew'
    when v_offline then 'offline_consistent'
    else 'consistent' end;

  -- Answers: "only ask if", required, type, choice and range (Part 46, P46-9).
  perform p360_check_answers(act.instrument_version_id, p_payload);

  insert into participant_responses (participant_id, activity_id, instrument_version_id, payload, entered_at_device,
                                     device_timezone, timezone_offset, submitted_offline, clock_integrity_status,
                                     window_evaluation_result)
  values (act.participant_id, act.id, act.instrument_version_id, p_payload, v_device, p_device_timezone,
          p_timezone_offset, v_offline, v_clock, v_window)
  returning id into v_id;

  update participant_activities set status = 'completed', completed_at = now() where id = act.id;

  perform p360_log(act.participant_id, 'Diary answer received', 'participant',
    jsonb_build_object('activity_id', act.id, 'response_id', v_id, 'window', v_window, 'clock', v_clock, 'offline', v_offline));
  return jsonb_build_object('id', v_id, 'window', v_window, 'clock', v_clock);
end;
$$;

-- ── Row-level security: read-only for staff; participants keep reading their own versions (Part 45) ───────────────
-- The id lists come from security-definer helpers, so the policies on instruments / instrument_versions don't
-- query each other (that recursion is refused by Postgres).
create or replace function p360_library_instrument_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select i.id from instruments i where p360_library_can_edit(i.org_id)
$$;

create or replace function p360_library_version_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select v.id from instrument_versions v join instruments i on i.id = v.instrument_id where p360_library_can_edit(i.org_id)
$$;

create or replace function p360_self_instrument_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select distinct v.instrument_id from instrument_versions v join participant_activities a on a.instrument_version_id = v.id
  where a.participant_id in (select participant_self_ids())
$$;

drop policy if exists "org isolation" on instruments;
drop policy if exists "site staff read library" on instruments;
create policy "site staff read library" on instruments for select using (p360_library_can_edit(org_id));
drop policy if exists "participant reads own questionnaires" on instruments;
create policy "participant reads own questionnaires" on instruments for select using (id in (select p360_self_instrument_ids()));

drop policy if exists "site staff read library versions" on instrument_versions;
create policy "site staff read library versions" on instrument_versions for select using (
  instrument_id in (select p360_library_instrument_ids()));

drop policy if exists "site staff read library items" on instrument_items;
create policy "site staff read library items" on instrument_items for select using (
  instrument_version_id in (select p360_library_version_ids()));

drop policy if exists "site staff read library audit" on p360_audit_trail;
create policy "site staff read library audit" on p360_audit_trail for select
  using (participant_id is null and p360_library_can_edit(org_id));

-- ── Grants ────────────────────────────────────────────────────────────────────────────────────────────────────────
revoke execute on function p360_log_org(uuid, text, jsonb) from public, anon, authenticated;
revoke execute on function p360_apply_questionnaire(uuid, jsonb) from public, anon, authenticated;
revoke execute on function p360_check_answers(uuid, jsonb) from public, anon, authenticated;
revoke execute on function p360_library_instrument_ids() from public, anon;
revoke execute on function p360_library_version_ids() from public, anon;
revoke execute on function p360_self_instrument_ids() from public, anon;
grant execute on function p360_library_instrument_ids() to authenticated;
grant execute on function p360_library_version_ids() to authenticated;
grant execute on function p360_self_instrument_ids() to authenticated;
revoke execute on function p360_library_can_edit(uuid) from public, anon;
revoke execute on function p360_library_can_publish(uuid) from public, anon;
revoke execute on function p360_create_instrument(uuid, text, text, text, text, text, date, text[], integer, jsonb) from public, anon;
revoke execute on function p360_update_instrument(uuid, text, text, text, text, text, date, text[], integer) from public, anon;
revoke execute on function p360_save_draft(uuid, jsonb, text) from public, anon;
revoke execute on function p360_new_version(uuid, text) from public, anon;
revoke execute on function p360_publish_version(uuid, text) from public, anon;
revoke execute on function p360_retire_version(uuid, text) from public, anon;
revoke execute on function p360_discard_draft(uuid, text) from public, anon;

grant execute on function p360_apply_questionnaire(uuid, jsonb) to service_role;
grant execute on function p360_check_answers(uuid, jsonb) to service_role;
grant execute on function p360_library_can_edit(uuid) to authenticated;
grant execute on function p360_library_can_publish(uuid) to authenticated;
grant execute on function p360_create_instrument(uuid, text, text, text, text, text, date, text[], integer, jsonb) to authenticated;
grant execute on function p360_update_instrument(uuid, text, text, text, text, text, date, text[], integer) to authenticated;
grant execute on function p360_save_draft(uuid, jsonb, text) to authenticated;
grant execute on function p360_new_version(uuid, text) to authenticated;
grant execute on function p360_publish_version(uuid, text) to authenticated;
grant execute on function p360_retire_version(uuid, text) to authenticated;
grant execute on function p360_discard_draft(uuid, text) to authenticated;
