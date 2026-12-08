-- Part 50 (docs/part50-plan.md): Participant360 safety alerts (D14). Study-level alert settings and rules, alerts
-- raised in the database when an answer is saved, acknowledge / close with outcome, escalation to a backup by
-- pg_cron, and an email outbox (sent by /api/cron/p360-alerts; emails never carry answers or health data).
-- Participant360 tables only; audited in p360_audit_trail. Nothing is deleted.

-- ── Tables ────────────────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists p360_alert_settings (
  study_id uuid primary key references studies(id),
  org_id uuid not null references organizations(id),
  owner_id uuid,
  backup_id uuid,
  escalate_hours integer not null default 4 check (escalate_hours between 1 and 24),
  close_hours integer not null default 24 check (close_hours between 1 and 168),
  updated_at timestamptz not null default now(),
  updated_by uuid
);

create table if not exists p360_alert_rules (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  study_id uuid not null references studies(id),
  instrument_version_id uuid not null references instrument_versions(id),
  link_id text not null,
  operator text not null check (operator in ('>=', '<=', '=')),
  value jsonb not null,
  level text not null check (level in ('urgent', 'review')),
  label text not null check (length(label) between 3 and 200),
  active boolean not null default true,
  add_reason text not null,
  created_at timestamptz not null default now(),
  created_by uuid not null,
  retired_at timestamptz,
  retired_by uuid,
  retire_reason text
);
create index if not exists p360_alert_rules_study on p360_alert_rules (study_id, instrument_version_id) where active;

create table if not exists p360_alerts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  study_id uuid not null references studies(id),
  participant_id uuid not null references participants(id),
  response_id uuid not null references participant_responses(id),
  rule_id uuid not null references p360_alert_rules(id),
  level text not null,
  label text not null,
  created_at timestamptz not null default now(),
  due_at timestamptz not null,
  acknowledged_at timestamptz,
  acknowledged_by uuid,
  acknowledged_by_email text,
  escalated_at timestamptz,
  closed_at timestamptz,
  closed_by uuid,
  closed_by_email text,
  outcome text check (outcome in ('no_action', 'advice', 'urgent_care', 'ae_reported', 'unreachable', 'other')),
  close_note text
);
create unique index if not exists p360_alerts_one_per_rule on p360_alerts (response_id, rule_id);
create index if not exists p360_alerts_open on p360_alerts (study_id, created_at) where closed_at is null;

create table if not exists p360_notifications (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  alert_id uuid not null references p360_alerts(id),
  kind text not null check (kind in ('new', 'escalated')),
  recipient_email text not null,
  status text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed')),
  attempts integer not null default 0,
  last_error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create unique index if not exists p360_notifications_once on p360_notifications (alert_id, kind, lower(recipient_email));
create index if not exists p360_notifications_pending on p360_notifications (created_at) where status in ('pending', 'sending');

alter table p360_alert_settings enable row level security;
alter table p360_alert_rules enable row level security;
alter table p360_alerts enable row level security;
alter table p360_notifications enable row level security;
drop policy if exists "study staff read" on p360_alert_settings;
create policy "study staff read" on p360_alert_settings for select using (site360_can_access_study(org_id, study_id));
drop policy if exists "study staff read" on p360_alert_rules;
create policy "study staff read" on p360_alert_rules for select using (site360_can_access_study(org_id, study_id));
drop policy if exists "study staff read" on p360_alerts;
create policy "study staff read" on p360_alerts for select using (site360_can_access_study(org_id, study_id));
-- p360_notifications: no policies (server only).

-- Alerts and rules are never deleted; only the functions below change them.
drop trigger if exists p360_alerts_no_delete on p360_alerts;
create trigger p360_alerts_no_delete before delete on p360_alerts for each row execute function p360_followup_guard();
drop trigger if exists p360_alert_rules_no_delete on p360_alert_rules;
create trigger p360_alert_rules_no_delete before delete on p360_alert_rules for each row execute function p360_followup_guard();

-- ── Helpers ───────────────────────────────────────────────────────────────────────────────────────────────────────
create or replace function p360_study_staff_can(p_study uuid, p_publish boolean) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and exists (select 1 from studies s where s.id = p_study
    and site360_can_access_study(s.org_id, s.id)
    and case when p_publish then p360_library_can_publish(s.org_id) else p360_library_can_edit(s.org_id) end)
$$;

-- Email addresses of active study staff who handle alerts (Coordinators, PIs, and Investigators who are study members).
create or replace function p360_alert_staff_emails(p_study uuid) returns setof text
language sql stable security definer set search_path = public as $$
  select distinct lower(ur.email) from user_roles ur join studies s on s.org_id = ur.org_id
  where s.id = p_study and ur.is_active and ur.email is not null
    and (ur.role in ('Site Coordinator', 'PI')
         or (ur.role = 'Investigator' and exists (select 1 from study_members sm where sm.user_id = ur.user_id::text
               and sm.study_id = p_study::text and coalesce(sm.is_active, true))))
$$;

create or replace function p360_user_email(p_user uuid, p_org uuid) returns text
language sql stable security definer set search_path = public as $$
  select lower(email) from user_roles where user_id = p_user and org_id = p_org and is_active limit 1
$$;

create or replace function p360_queue_alert_mail(p_alert uuid, p_kind text) returns void
language plpgsql security definer set search_path = public as $$
declare
  a p360_alerts;
  st p360_alert_settings;
  v_to text[];
begin
  select * into a from p360_alerts where id = p_alert;
  select * into st from p360_alert_settings where study_id = a.study_id;
  if p_kind = 'new' then
    v_to := array_remove(array[p360_user_email(st.owner_id, a.org_id)], null);
  else
    v_to := array_remove(array[p360_user_email(st.backup_id, a.org_id), p360_user_email(st.owner_id, a.org_id)], null);
  end if;
  if coalesce(array_length(v_to, 1), 0) = 0 then
    v_to := array(select p360_alert_staff_emails(a.study_id));
  end if;
  insert into p360_notifications (org_id, alert_id, kind, recipient_email)
    select a.org_id, a.id, p_kind, e from unnest(v_to) e
    on conflict do nothing;
end;
$$;

-- ── Evaluation: when an answer is saved (participant or site entry) ──────────────────────────────────────────────
create or replace function p360_rule_matches(p_op text, p_rule jsonb, p_answer jsonb) returns boolean
language plpgsql immutable as $$
begin
  if p_answer is null or jsonb_typeof(p_answer) = 'null' then return false; end if;
  if p_op = '=' then
    if jsonb_typeof(p_answer) = 'number' and jsonb_typeof(p_rule) = 'number' then
      return (p_answer #>> '{}')::numeric = (p_rule #>> '{}')::numeric;
    end if;
    return p_answer = p_rule;
  end if;
  if jsonb_typeof(p_answer) <> 'number' or jsonb_typeof(p_rule) <> 'number' then return false; end if;
  if p_op = '>=' then return (p_answer #>> '{}')::numeric >= (p_rule #>> '{}')::numeric; end if;
  if p_op = '<=' then return (p_answer #>> '{}')::numeric <= (p_rule #>> '{}')::numeric; end if;
  return false;
end;
$$;

create or replace function p360_evaluate_alerts() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  p participants;
  r p360_alert_rules;
  st p360_alert_settings;
  v_id uuid;
begin
  select * into p from participants where id = new.participant_id;
  if p.id is null then return new; end if;
  select * into st from p360_alert_settings where study_id = p.study_id;
  for r in select * from p360_alert_rules where study_id = p.study_id and instrument_version_id = new.instrument_version_id
           and active and created_at <= now()
  loop
    if p360_rule_matches(r.operator, r.value, new.payload -> r.link_id) then
      insert into p360_alerts (org_id, study_id, participant_id, response_id, rule_id, level, label, due_at)
        values (p.org_id, p.study_id, p.id, new.id, r.id, r.level, r.label, now() + make_interval(hours => coalesce(st.close_hours, 24)))
        on conflict (response_id, rule_id) do nothing
        returning id into v_id;
      if v_id is not null then
        perform p360_log(p.id, 'Safety alert raised', 'system', jsonb_build_object('alert_id', v_id, 'rule_id', r.id, 'level', r.level, 'response_id', new.id));
        perform p360_queue_alert_mail(v_id, 'new');
      end if;
    end if;
  end loop;
  return new;
end;
$$;
drop trigger if exists p360_evaluate_alerts on participant_responses;
create trigger p360_evaluate_alerts after insert on participant_responses for each row execute function p360_evaluate_alerts();

-- The participant's portal asks whether the answer it just sent raised an alert (to show the safety message).
create or replace function p360_response_raised_alert(p_response uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from p360_alerts a join participant_responses r on r.id = a.response_id
                 where a.response_id = p_response and r.participant_id in (select participant_self_ids()))
$$;

-- ── Settings and rules (Investigator or PI) ──────────────────────────────────────────────────────────────────────
create or replace function p360_save_alert_settings(p_study uuid, p_owner uuid, p_backup uuid, p_escalate_hours integer, p_close_hours integer)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := p360_study_org(p_study);
  before p360_alert_settings;
begin
  if v_org is null or not site360_can_access_study(v_org, p_study) then raise exception 'not_found' using errcode = 'P0002'; end if;
  if not p360_library_can_publish(v_org) then raise exception 'forbidden_alert_setup' using errcode = 'P0001'; end if;
  if coalesce(p_escalate_hours, 0) not between 1 and 24 or coalesce(p_close_hours, 0) not between 1 and 168
     or (p_owner is not null and p_owner = p_backup) then
    raise exception 'bad_alert_settings' using errcode = 'P0001';
  end if;
  if (p_owner is not null and p360_user_email(p_owner, v_org) is null) or (p_backup is not null and p360_user_email(p_backup, v_org) is null) then
    raise exception 'bad_alert_settings' using errcode = 'P0001';
  end if;
  select * into before from p360_alert_settings where study_id = p_study;
  insert into p360_alert_settings (study_id, org_id, owner_id, backup_id, escalate_hours, close_hours, updated_at, updated_by)
    values (p_study, v_org, p_owner, p_backup, p_escalate_hours, p_close_hours, now(), auth.uid())
    on conflict (study_id) do update set owner_id = excluded.owner_id, backup_id = excluded.backup_id,
      escalate_hours = excluded.escalate_hours, close_hours = excluded.close_hours, updated_at = now(), updated_by = auth.uid();
  perform p360_log_org(v_org, 'Alert settings saved', jsonb_build_object('study_id', p_study, 'owner_id', p_owner, 'backup_id', p_backup,
    'escalate_hours', p_escalate_hours, 'close_hours', p_close_hours, 'before', to_jsonb(before)));
end;
$$;

create or replace function p360_add_alert_rule(p_study uuid, p_version uuid, p_link_id text, p_operator text, p_value jsonb,
                                               p_level text, p_label text, p_reason text)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := p360_study_org(p_study);
  it instrument_items;
  v_id uuid;
begin
  if v_org is null or not site360_can_access_study(v_org, p_study) then raise exception 'not_found' using errcode = 'P0002'; end if;
  if not p360_library_can_publish(v_org) then raise exception 'forbidden_alert_setup' using errcode = 'P0001'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required' using errcode = 'P0001'; end if;
  if not exists (select 1 from instrument_versions v join instruments i on i.id = v.instrument_id
                 where v.id = p_version and v.status in ('published', 'retired') and i.org_id = v_org) then
    raise exception 'version_not_published' using errcode = 'P0001';
  end if;
  select * into it from instrument_items where instrument_version_id = p_version and link_id = p_link_id;
  if it.id is null or p_level not in ('urgent', 'review') or length(trim(coalesce(p_label, ''))) not between 3 and 200
     or p_operator not in ('>=', '<=', '=') or p_value is null then
    raise exception 'bad_alert_rule' using errcode = 'P0001';
  end if;
  -- The test must suit the question: numbers for number questions, yes/no for yes/no, a listed code for choices.
  if it.item_type in ('integer', 'decimal') then
    if jsonb_typeof(p_value) <> 'number' then raise exception 'bad_alert_rule' using errcode = 'P0001'; end if;
  elsif it.item_type = 'boolean' then
    if p_operator <> '=' or jsonb_typeof(p_value) <> 'boolean' then raise exception 'bad_alert_rule' using errcode = 'P0001'; end if;
  elsif it.item_type = 'choice' then
    if p_operator <> '=' or not exists (select 1 from jsonb_array_elements(coalesce(it.options_json, '[]'::jsonb)) o where o -> 'code' = p_value) then
      raise exception 'bad_alert_rule' using errcode = 'P0001';
    end if;
  else
    raise exception 'bad_alert_rule' using errcode = 'P0001';
  end if;
  insert into p360_alert_rules (org_id, study_id, instrument_version_id, link_id, operator, value, level, label, add_reason, created_by)
    values (v_org, p_study, p_version, p_link_id, p_operator, p_value, p_level, trim(p_label), trim(p_reason), auth.uid())
    returning id into v_id;
  perform p360_log_org(v_org, 'Alert rule added', jsonb_build_object('rule_id', v_id, 'study_id', p_study, 'version_id', p_version,
    'link_id', p_link_id, 'operator', p_operator, 'value', p_value, 'level', p_level, 'reason', trim(p_reason)));
  return v_id;
end;
$$;

create or replace function p360_retire_alert_rule(p_rule uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  r p360_alert_rules;
begin
  select * into r from p360_alert_rules where id = p_rule for update;
  if r.id is null or not site360_can_access_study(r.org_id, r.study_id) then raise exception 'not_found' using errcode = 'P0002'; end if;
  if not p360_library_can_publish(r.org_id) then raise exception 'forbidden_alert_setup' using errcode = 'P0001'; end if;
  if not r.active then raise exception 'rule_retired' using errcode = 'P0001'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required' using errcode = 'P0001'; end if;
  update p360_alert_rules set active = false, retired_at = now(), retired_by = auth.uid(), retire_reason = trim(p_reason) where id = r.id;
  perform p360_log_org(r.org_id, 'Alert rule retired', jsonb_build_object('rule_id', r.id, 'reason', trim(p_reason)));
end;
$$;

-- ── Working an alert (Coordinator, Investigator, PI) ─────────────────────────────────────────────────────────────
create or replace function p360_acknowledge_alert(p_alert uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  a p360_alerts;
begin
  select * into a from p360_alerts where id = p_alert for update;
  if a.id is null or not site360_can_access_study(a.org_id, a.study_id) then raise exception 'not_found' using errcode = 'P0002'; end if;
  if not p360_library_can_edit(a.org_id) then raise exception 'forbidden_alert' using errcode = 'P0001'; end if;
  if a.closed_at is not null then raise exception 'alert_closed' using errcode = 'P0001'; end if;
  if a.acknowledged_at is not null then raise exception 'already_acknowledged' using errcode = 'P0001'; end if;
  update p360_alerts set acknowledged_at = now(), acknowledged_by = auth.uid(), acknowledged_by_email = jwt_email() where id = a.id;
  perform p360_log(a.participant_id, 'Safety alert acknowledged', 'staff', jsonb_build_object('alert_id', a.id));
end;
$$;

create or replace function p360_close_alert(p_alert uuid, p_outcome text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare
  a p360_alerts;
  v_note text := trim(coalesce(p_note, ''));
begin
  select * into a from p360_alerts where id = p_alert for update;
  if a.id is null or not site360_can_access_study(a.org_id, a.study_id) then raise exception 'not_found' using errcode = 'P0002'; end if;
  if not p360_library_can_edit(a.org_id) then raise exception 'forbidden_alert' using errcode = 'P0001'; end if;
  if a.closed_at is not null then raise exception 'alert_closed' using errcode = 'P0001'; end if;
  if p_outcome is null or p_outcome not in ('no_action', 'advice', 'urgent_care', 'ae_reported', 'unreachable', 'other') then
    raise exception 'bad_outcome' using errcode = 'P0001';
  end if;
  if length(v_note) < 3 or length(v_note) > 2000 then raise exception 'note_required' using errcode = 'P0001'; end if;
  update p360_alerts set closed_at = now(), closed_by = auth.uid(), closed_by_email = jwt_email(), outcome = p_outcome, close_note = v_note,
    acknowledged_at = coalesce(acknowledged_at, now()), acknowledged_by = coalesce(acknowledged_by, auth.uid()),
    acknowledged_by_email = coalesce(acknowledged_by_email, jwt_email())
  where id = a.id;
  perform p360_log(a.participant_id, 'Safety alert closed', 'staff', jsonb_build_object('alert_id', a.id, 'outcome', p_outcome, 'note', v_note));
end;
$$;

-- No other changes to alerts: only the columns the functions above (and escalation) set may change.
create or replace function p360_alerts_guard() returns trigger
language plpgsql set search_path = public as $$
declare
  v_keep text[] := array['acknowledged_at', 'acknowledged_by', 'acknowledged_by_email', 'escalated_at', 'closed_at', 'closed_by',
                         'closed_by_email', 'outcome', 'close_note'];
begin
  if (to_jsonb(new) - v_keep) <> (to_jsonb(old) - v_keep) then raise exception 'p360_alerts: only status fields can change'; end if;
  if old.closed_at is not null then raise exception 'p360_alerts: a closed alert can''t change'; end if;
  return new;
end;
$$;
drop trigger if exists p360_alerts_guard on p360_alerts;
create trigger p360_alerts_guard before update on p360_alerts for each row execute function p360_alerts_guard();

-- ── Escalation (pg_cron every 15 minutes) ────────────────────────────────────────────────────────────────────────
create or replace function p360_escalate_alerts() returns integer
language plpgsql security definer set search_path = public as $$
declare
  r record;
  n integer := 0;
begin
  if auth.uid() is not null then raise exception 'forbidden' using errcode = '42501'; end if;
  for r in
    update p360_alerts a set escalated_at = now()
    from p360_alerts x left join p360_alert_settings s on s.study_id = x.study_id
    where a.id = x.id and a.acknowledged_at is null and a.closed_at is null and a.escalated_at is null
      and a.created_at + make_interval(hours => coalesce(s.escalate_hours, 4)) <= now()
    returning a.id, a.participant_id
  loop
    perform p360_log(r.participant_id, 'Safety alert escalated', 'system', jsonb_build_object('alert_id', r.id));
    perform p360_queue_alert_mail(r.id, 'escalated');
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- ── Outbox (server only: the /api/cron/p360-alerts route, service role) ──────────────────────────────────────────
create or replace function p360_claim_notifications(p_limit integer default 50)
returns table (id uuid, kind text, recipient_email text, attempts integer, study_code text, participant_code text,
               level text, label text, due_at timestamptz, escalated boolean)
language sql security definer set search_path = public as $$
  with c as (
    select n.id from p360_notifications n
    where (n.status = 'pending' or (n.status = 'sending' and n.created_at < now() - interval '10 minutes')) and n.attempts < 5
    order by n.created_at limit greatest(1, least(coalesce(p_limit, 50), 200))
    for update skip locked
  ), u as (
    update p360_notifications n set status = 'sending', attempts = n.attempts + 1 from c where n.id = c.id
    returning n.id, n.kind, n.recipient_email, n.attempts, n.alert_id
  )
  select u.id, u.kind, u.recipient_email, u.attempts, s.study_id, p.participant_code, a.level, a.label, a.due_at, a.escalated_at is not null
  from u join p360_alerts a on a.id = u.alert_id join participants p on p.id = a.participant_id join studies s on s.id = a.study_id
$$;

create or replace function p360_mark_notification(p_id uuid, p_sent boolean, p_error text) returns void
language sql security definer set search_path = public as $$
  update p360_notifications set
    status = case when p_sent then 'sent' when attempts >= 5 then 'failed' else 'pending' end,
    sent_at = case when p_sent then now() else sent_at end,
    last_error = case when p_sent then null else left(p_error, 500) end
  where id = p_id
$$;

-- ── Staff read: alerts with participant code and delivery problems ───────────────────────────────────────────────
create or replace function p360_alert_list(p_study uuid)
returns table (id uuid, rule_id uuid, participant_id uuid, participant_code text, level text, label text, questionnaire text, created_at timestamptz,
               due_at timestamptz, acknowledged_at timestamptz, acknowledged_by_email text, escalated_at timestamptz,
               closed_at timestamptz, closed_by_email text, outcome text, close_note text, answer jsonb, question text, failed_emails integer)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_org uuid := p360_study_org(p_study);
begin
  if v_org is null or auth.uid() is null or not site360_can_access_study(v_org, p_study) then raise exception 'not_found' using errcode = 'P0002'; end if;
  return query
  select a.id, a.rule_id, a.participant_id, p.participant_code, a.level, a.label, coalesce(i.name, 'Questionnaire'), a.created_at, a.due_at,
    a.acknowledged_at, a.acknowledged_by_email, a.escalated_at, a.closed_at, a.closed_by_email, a.outcome, a.close_note,
    r.payload -> ru.link_id, it.label_en,
    (select count(*)::int from p360_notifications n where n.alert_id = a.id and n.status = 'failed')
  from p360_alerts a
  join participants p on p.id = a.participant_id
  join participant_responses r on r.id = a.response_id
  join p360_alert_rules ru on ru.id = a.rule_id
  left join instrument_items it on it.instrument_version_id = ru.instrument_version_id and it.link_id = ru.link_id
  left join instrument_versions v on v.id = ru.instrument_version_id
  left join instruments i on i.id = v.instrument_id
  where a.study_id = p_study
  order by (a.closed_at is null) desc, (a.level = 'urgent') desc, a.created_at desc
  limit 500;
end;
$$;

-- ── Grants and schedule ───────────────────────────────────────────────────────────────────────────────────────────
do $$
declare f text;
begin
  foreach f in array array['p360_queue_alert_mail(uuid, text)', 'p360_alert_staff_emails(uuid)', 'p360_user_email(uuid, uuid)',
                           'p360_escalate_alerts()', 'p360_claim_notifications(integer)', 'p360_mark_notification(uuid, boolean, text)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
  foreach f in array array['p360_save_alert_settings(uuid, uuid, uuid, integer, integer)',
                           'p360_add_alert_rule(uuid, uuid, text, text, jsonb, text, text, text)', 'p360_retire_alert_rule(uuid, text)',
                           'p360_acknowledge_alert(uuid)', 'p360_close_alert(uuid, text, text)', 'p360_alert_list(uuid)',
                           'p360_response_raised_alert(uuid)', 'p360_study_staff_can(uuid, boolean)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

select cron.unschedule('p360-escalate-alerts') where exists (select 1 from cron.job where jobname = 'p360-escalate-alerts');
select cron.schedule('p360-escalate-alerts', '*/15 * * * *', $$select public.p360_escalate_alerts()$$);
