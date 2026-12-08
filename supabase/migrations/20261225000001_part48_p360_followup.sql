-- Part 48 (docs/part48-plan.md): Participant360 site follow-up. Missed-entry queue with reason codes (D15), the
-- "3 missed in a row" PI review flag (D15), the "no sync in 8 days" flag (D16), and a participant timeline.
-- Participant360 tables only. Reads go through functions that check study access, so the flag rules live in one place.
-- Nothing is deleted; follow-ups and PI reviews are append-only and audited in p360_audit_trail.

-- ── Last sync ─────────────────────────────────────────────────────────────────────────────────────────────────────
alter table p360_accounts add column if not exists last_seen_at timestamptz;

-- Called by the portal's /me route: the server stamps when this participant's app last reached us.
create or replace function p360_touch() returns void
language sql security definer set search_path = public as $$
  update p360_accounts set last_seen_at = now()
  where auth_user_id = auth.uid() and status = 'active' and auth.uid() is not null
$$;

-- ── Tables ────────────────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists p360_followups (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  study_id uuid not null references studies(id),
  participant_id uuid not null references participants(id),
  activity_id uuid not null references participant_activities(id),
  reason text not null check (reason in ('forgot', 'technical', 'unwell', 'withdrew', 'other')),
  contact_method text not null check (contact_method in ('phone', 'email', 'text', 'visit', 'unreachable')),
  note text check (note is null or length(note) <= 2000),
  created_at timestamptz not null default now(),
  created_by uuid not null,
  created_by_email text
);
create unique index if not exists p360_followups_one_per_window on p360_followups (activity_id);
create index if not exists p360_followups_participant on p360_followups (participant_id, created_at);

create table if not exists p360_pi_reviews (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  study_id uuid not null references studies(id),
  participant_id uuid not null references participants(id),
  note text not null check (length(note) between 3 and 2000),
  created_at timestamptz not null default now(),
  created_by uuid not null,
  created_by_email text
);
create index if not exists p360_pi_reviews_participant on p360_pi_reviews (participant_id, created_at);

alter table p360_followups enable row level security;
alter table p360_pi_reviews enable row level security;
drop policy if exists "study staff read" on p360_followups;
create policy "study staff read" on p360_followups for select using (site360_can_access_study(org_id, study_id));
drop policy if exists "study staff read" on p360_pi_reviews;
create policy "study staff read" on p360_pi_reviews for select using (site360_can_access_study(org_id, study_id));
-- No insert/update/delete policies: writes only through the functions below.

create or replace function p360_followup_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' and auth.uid() is null then return old; end if; -- service role: test cleanup only
  raise exception '% is append-only: % is not allowed', tg_table_name, tg_op;
end;
$$;
drop trigger if exists p360_followups_append_only on p360_followups;
create trigger p360_followups_append_only before update or delete on p360_followups
  for each row execute function p360_followup_guard();
drop trigger if exists p360_pi_reviews_append_only on p360_pi_reviews;
create trigger p360_pi_reviews_append_only before update or delete on p360_pi_reviews
  for each row execute function p360_followup_guard();

-- Server stamps who and when.
create or replace function p360_followup_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.created_at := now();
  new.created_by := auth.uid();
  new.created_by_email := jwt_email();
  return new;
end;
$$;
drop trigger if exists p360_followups_stamp on p360_followups;
create trigger p360_followups_stamp before insert on p360_followups for each row execute function p360_followup_stamp();
drop trigger if exists p360_pi_reviews_stamp on p360_pi_reviews;
create trigger p360_pi_reviews_stamp before insert on p360_pi_reviews for each row execute function p360_followup_stamp();

-- ── Rules ─────────────────────────────────────────────────────────────────────────────────────────────────────────
-- Still taking part: missed entries of these participants need follow-up.
create or replace function p360_participant_taking_part(p_status text) returns boolean
language sql immutable as $$
  select regexp_replace(lower(trim(coalesce(p_status, ''))), '[[:space:]_-]+', '_', 'g') in ('enrolled', 'active', 'randomized', 'follow_up')
$$;

-- Missed windows in a row, counting back from the latest closed window (cancelled windows are skipped).
-- last_missed_end = when the server marked the latest of them missed: a PI review only covers misses known then.
create or replace function p360_missed_streak(p_participant uuid) returns table (streak integer, last_missed_end timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare
  r record;
  n integer := 0;
  v_last timestamptz;
begin
  for r in
    select status, window_end, missing_at from participant_activities
    where participant_id = p_participant and status in ('completed', 'missing') and window_end < now()
    order by window_end desc
  loop
    exit when r.status <> 'missing';
    n := n + 1;
    v_last := greatest(v_last, coalesce(r.missing_at, r.window_end));
  end loop;
  return query select n, v_last;
end;
$$;

-- ── Writes ────────────────────────────────────────────────────────────────────────────────────────────────────────
create or replace function p360_record_followup(p_activity uuid, p_reason text, p_method text, p_note text)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  a participant_activities;
  p participants;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_id uuid;
begin
  select * into a from participant_activities where id = p_activity;
  if a.id is null or not p360_staff_can(a.participant_id) then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into p from participants where id = a.participant_id;
  if not p360_library_can_edit(p.org_id) then raise exception 'forbidden_followup' using errcode = 'P0001'; end if;
  if a.status <> 'missing' then raise exception 'not_missing' using errcode = 'P0001'; end if;
  if exists (select 1 from p360_followups where activity_id = a.id) then raise exception 'already_followed_up' using errcode = 'P0001'; end if;
  if p_reason not in ('forgot', 'technical', 'unwell', 'withdrew', 'other')
     or p_method not in ('phone', 'email', 'text', 'visit', 'unreachable') then
    raise exception 'bad_followup' using errcode = 'P0001';
  end if;
  if (p_reason = 'other' or p_method = 'unreachable') and (v_note is null or length(v_note) < 3) then
    raise exception 'note_required' using errcode = 'P0001';
  end if;
  if v_note is not null and length(v_note) > 2000 then raise exception 'bad_followup' using errcode = 'P0001'; end if;

  insert into p360_followups (org_id, study_id, participant_id, activity_id, reason, contact_method, note, created_by)
    values (p.org_id, p.study_id, p.id, a.id, p_reason, p_method, v_note, auth.uid())
    returning id into v_id;
  perform p360_log(p.id, 'Missed entry followed up', 'staff',
                   jsonb_build_object('activity_id', a.id, 'reason', p_reason, 'contact_method', p_method, 'note', v_note));
  return v_id;
end;
$$;

create or replace function p360_record_pi_review(p_participant uuid, p_note text)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  p participants;
  v_note text := trim(coalesce(p_note, ''));
  v_id uuid;
begin
  if not p360_staff_can(p_participant) then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into p from participants where id = p_participant;
  if not p360_library_can_publish(p.org_id) then raise exception 'forbidden_pi_review' using errcode = 'P0001'; end if;
  if length(v_note) < 3 or length(v_note) > 2000 then raise exception 'note_required' using errcode = 'P0001'; end if;

  insert into p360_pi_reviews (org_id, study_id, participant_id, note, created_by)
    values (p.org_id, p.study_id, p.id, v_note, auth.uid())
    returning id into v_id;
  perform p360_log(p.id, 'PI review recorded', 'staff',
                   jsonb_build_object('note', v_note, 'streak', (select streak from p360_missed_streak(p.id))));
  return v_id;
end;
$$;

-- ── Reads (staff) ─────────────────────────────────────────────────────────────────────────────────────────────────
-- One row per participant of the study who has an account or any window, with counts and flags.
create or replace function p360_followup_overview(p_study uuid)
returns table (
  participant_id uuid, participant_code text, full_name text, status text, account_status text,
  last_sync timestamptz, closed integer, completed integer, completed_offline integer, missed integer,
  open_followups integer, streak integer, pi_flag boolean, no_sync_flag boolean, next_window_start timestamptz
)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_org uuid := p360_study_org(p_study);
begin
  if v_org is null or auth.uid() is null or not site360_can_access_study(v_org, p_study) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  return query
  with ps as (
    select p.* from participants p
    where p.study_id = p_study
      and (exists (select 1 from participant_activities a where a.participant_id = p.id)
           or exists (select 1 from p360_accounts c where c.participant_id = p.id))
  ),
  w as (
    select a.participant_id,
      count(*) filter (where a.status in ('completed', 'missing') and a.window_end < now())::int as closed,
      count(*) filter (where a.status = 'completed')::int as completed,
      count(*) filter (where a.status = 'completed' and exists (
        select 1 from participant_responses r where r.activity_id = a.id and r.submitted_offline))::int as completed_offline,
      count(*) filter (where a.status = 'missing')::int as missed,
      count(*) filter (where a.status = 'missing' and not exists (select 1 from p360_followups f where f.activity_id = a.id))::int as open_fu,
      bool_or(a.window_end < now() and a.window_end > now() - interval '8 days' and a.status in ('completed', 'missing')) as recent_closed,
      min(a.window_start) filter (where a.status in ('scheduled', 'due') and a.window_end > now()) as next_start
    from participant_activities a
    where a.participant_id in (select id from ps)
    group by a.participant_id
  ),
  sync as (
    select ps.id as participant_id, c.status as account_status,
      greatest(c.last_seen_at, (select max(r.received_at_server) from participant_responses r where r.participant_id = ps.id)) as last_sync
    from ps left join p360_accounts c on c.participant_id = ps.id
  )
  select ps.id, ps.participant_code, ps.full_name, ps.status, s.account_status, s.last_sync,
    coalesce(w.closed, 0), coalesce(w.completed, 0), coalesce(w.completed_offline, 0), coalesce(w.missed, 0),
    case when p360_participant_taking_part(ps.status) then coalesce(w.open_fu, 0) else 0 end,
    st.streak,
    p360_participant_taking_part(ps.status) and st.streak >= 3
      and not exists (select 1 from p360_pi_reviews v where v.participant_id = ps.id and v.created_at > st.last_missed_end),
    p360_participant_taking_part(ps.status) and s.account_status = 'active' and coalesce(w.recent_closed, false)
      and (s.last_sync is null or s.last_sync < now() - interval '8 days'),
    w.next_start
  from ps
  left join w on w.participant_id = ps.id
  left join sync s on s.participant_id = ps.id
  cross join lateral p360_missed_streak(ps.id) st
  order by ps.participant_code;
end;
$$;

-- Missed windows still waiting for a follow-up, oldest first.
create or replace function p360_followup_queue(p_study uuid)
returns table (activity_id uuid, participant_id uuid, participant_code text, questionnaire text,
               window_start timestamptz, window_end timestamptz, missing_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_org uuid := p360_study_org(p_study);
begin
  if v_org is null or auth.uid() is null or not site360_can_access_study(v_org, p_study) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  return query
  select a.id, p.id, p.participant_code, coalesce(i.name, 'Questionnaire'), a.window_start, a.window_end, a.missing_at
  from participant_activities a
  join participants p on p.id = a.participant_id
  left join instrument_versions v on v.id = a.instrument_version_id
  left join instruments i on i.id = v.instrument_id
  where p.study_id = p_study and a.status = 'missing' and p360_participant_taking_part(p.status)
    and not exists (select 1 from p360_followups f where f.activity_id = a.id)
  order by a.window_end asc;
end;
$$;

-- Everything about one participant: windows (with answers and follow-up), PI reviews.
create or replace function p360_participant_timeline(p_participant uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  p participants;
begin
  if auth.uid() is null or not p360_staff_can(p_participant) then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into p from participants where id = p_participant;
  return jsonb_build_object(
    'participant', jsonb_build_object('id', p.id, 'participant_code', p.participant_code, 'full_name', p.full_name,
                                      'status', p.status, 'enrolled_at', p.enrolled_at),
    'streak', (select streak from p360_missed_streak(p.id)),
    'windows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'questionnaire', coalesce(i.name, 'Questionnaire'), 'version', v.version_label,
        'window_start', a.window_start, 'window_end', a.window_end, 'status', a.status,
        'missing_at', a.missing_at, 'cancelled_at', a.cancelled_at, 'cancel_reason', a.cancel_reason,
        'response', (select jsonb_build_object('received_at', r.received_at_server, 'offline', r.submitted_offline,
                                               'answers', r.payload)
                     from participant_responses r where r.activity_id = a.id order by r.received_at_server limit 1),
        'followup', (select jsonb_build_object('reason', f.reason, 'contact_method', f.contact_method, 'note', f.note,
                                               'created_at', f.created_at, 'by', f.created_by_email)
                     from p360_followups f where f.activity_id = a.id),
        'items', (select jsonb_agg(jsonb_build_object('link_id', it.link_id, 'text', it.label_en, 'options', it.options_json)
                                   order by it.item_order)
                  from instrument_items it where it.instrument_version_id = a.instrument_version_id
                    and exists (select 1 from participant_responses r2 where r2.activity_id = a.id))
      ) order by a.window_start)
      from participant_activities a
      left join instrument_versions v on v.id = a.instrument_version_id
      left join instruments i on i.id = v.instrument_id
      where a.participant_id = p.id), '[]'::jsonb),
    'reviews', coalesce((
      select jsonb_agg(jsonb_build_object('note', r.note, 'created_at', r.created_at, 'by', r.created_by_email) order by r.created_at)
      from p360_pi_reviews r where r.participant_id = p.id), '[]'::jsonb)
  );
end;
$$;

-- ── Grants ────────────────────────────────────────────────────────────────────────────────────────────────────────
revoke execute on function p360_touch() from public, anon;
grant execute on function p360_touch() to authenticated;
revoke execute on function p360_missed_streak(uuid) from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array['p360_record_followup(uuid, text, text, text)', 'p360_record_pi_review(uuid, text)',
                           'p360_followup_overview(uuid)', 'p360_followup_queue(uuid)', 'p360_participant_timeline(uuid)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
