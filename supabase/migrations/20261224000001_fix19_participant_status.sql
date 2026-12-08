-- Fix 19: Site360 can change a participant's status (Screening → Enrolled, and on to Active, Follow-up, Completed,
-- Withdrawn, Screen failed, Lost to follow-up). Until now nothing could, so no one could be enrolled or invited to
-- Participant360.
--
-- * One function, site360_set_participant_status(), is the only path the app uses. It checks the caller can work with
--   this participant's study (same rule as the Site360 participant list), allows only forward moves, requires a reason,
--   stamps enrolled_at / withdrawn_at with the server clock and writes "Participant status changed" to
--   p360_audit_trail (who, from, to, reason; P360-D19).
-- * Diary windows follow automatically: the Part 47 trigger on participants creates them on Enrolled / Active and
--   cancels open ones on Withdrawn / Completed / Screen failed / Lost to follow-up.
-- * Stored values are lower case and match p360_participant_active() / p360_participant_ended():
--   screening, enrolled, active, follow_up, completed, withdrawn, 'screen failed', 'lost to follow-up'.
-- No table changes. Nothing is deleted.

create or replace function site360_status_key(p_status text) returns text
language sql immutable as $$
  select regexp_replace(lower(trim(coalesce(p_status, ''))), '[[:space:]_-]+', '_', 'g')
$$;

create or replace function site360_set_participant_status(p_participant uuid, p_status text, p_reason text)
returns table (status text, enrolled_at timestamptz, withdrawn_at timestamptz)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  p participants;
  v_from text;
  v_to text := site360_status_key(p_status);
  v_reason text := trim(coalesce(p_reason, ''));
  v_store text;
  v_allowed text[];
begin
  if auth.uid() is null or not p360_staff_can(p_participant) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if length(v_reason) < 3 or length(v_reason) > 1000 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;

  select * into p from participants where id = p_participant for update;
  v_from := site360_status_key(p.status);

  -- Forward moves only. Ended statuses (completed, withdrawn, screen failed, lost to follow-up) are final.
  v_allowed := case v_from
    when '' then array['screening', 'enrolled', 'screen_failed', 'withdrawn']
    when 'screening' then array['enrolled', 'screen_failed', 'withdrawn']
    when 'enrolled' then array['active', 'follow_up', 'completed', 'withdrawn', 'lost_to_follow_up']
    when 'randomized' then array['active', 'follow_up', 'completed', 'withdrawn', 'lost_to_follow_up']
    when 'active' then array['follow_up', 'completed', 'withdrawn', 'lost_to_follow_up']
    when 'follow_up' then array['completed', 'withdrawn', 'lost_to_follow_up']
    else array[]::text[]
  end;
  if not (v_to = any (v_allowed)) then
    raise exception 'bad_status_change' using errcode = 'P0001', detail = coalesce(nullif(v_from, ''), 'none') || ' -> ' || v_to;
  end if;

  v_store := case v_to
    when 'screen_failed' then 'screen failed'
    when 'lost_to_follow_up' then 'lost to follow-up'
    else v_to
  end;

  update participants set
    status = v_store,
    enrolled_at = case when v_to = 'enrolled' and participants.enrolled_at is null then now() else participants.enrolled_at end,
    withdrawn_at = case when v_to in ('withdrawn', 'lost_to_follow_up') then now() else participants.withdrawn_at end,
    withdrawal_reason = case when v_to in ('withdrawn', 'lost_to_follow_up') then left(v_reason, 1000) else participants.withdrawal_reason end,
    updated_at = now()
  where participants.id = p.id;

  perform p360_log(p.id, 'Participant status changed', 'staff',
                   jsonb_build_object('from', coalesce(p.status, ''), 'to', v_store, 'reason', v_reason));

  return query select x.status, x.enrolled_at, x.withdrawn_at from participants x where x.id = p.id;
end;
$$;

revoke execute on function site360_set_participant_status(uuid, text, text) from public, anon;
grant execute on function site360_set_participant_status(uuid, text, text) to authenticated;
