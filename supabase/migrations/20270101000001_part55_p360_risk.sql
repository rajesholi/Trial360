-- Part 55 (docs/part55-60-plan.md, D30): "at risk" flag from rules anyone can check. Read only: no table, no writes.
-- Signals over the last 28 days, participants taking part only. Points: missed in a row 2 (2) or 3+ (3); completed
-- under 70% of closed windows in 14 days with at least 3 closed (2); entries getting later, this week's average time
-- into the window 0.25 or more later than the week before, at least 2 entries each week (1); no sync 8 days (2);
-- 2+ safety alerts in 14 days (1); 2+ correction requests in 28 days (1). Level: 0-1 none, 2-3 watch, 4+ at_risk.
begin;

create or replace function p360_risk(p_study uuid)
returns table (participant_id uuid, score integer, level text, reasons jsonb)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_org uuid := p360_study_org(p_study);
begin
  if v_org is null or auth.uid() is null or not site360_can_access_study(v_org, p_study) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  return query
  with o as (select * from p360_followup_overview(p_study)),
  w as (
    select a.participant_id,
      count(*) filter (where a.status in ('completed', 'missing') and a.window_end < now() and a.window_end >= now() - interval '14 days')::int as closed14,
      count(*) filter (where a.status = 'completed' and a.window_end < now() and a.window_end >= now() - interval '14 days')::int as done14,
      avg(extract(epoch from (a.completed_at - a.window_start)) / nullif(extract(epoch from (a.window_end - a.window_start)), 0))
        filter (where a.status = 'completed' and a.completed_at >= now() - interval '7 days') as late_this,
      count(*) filter (where a.status = 'completed' and a.completed_at >= now() - interval '7 days')::int as n_this,
      avg(extract(epoch from (a.completed_at - a.window_start)) / nullif(extract(epoch from (a.window_end - a.window_start)), 0))
        filter (where a.status = 'completed' and a.completed_at >= now() - interval '14 days' and a.completed_at < now() - interval '7 days') as late_prev,
      count(*) filter (where a.status = 'completed' and a.completed_at >= now() - interval '14 days' and a.completed_at < now() - interval '7 days')::int as n_prev
    from participant_activities a
    where a.participant_id in (select o.participant_id from o)
    group by a.participant_id
  ),
  al as (
    select x.participant_id, count(*)::int as n from p360_alerts x
    where x.study_id = p_study and x.created_at >= now() - interval '14 days' group by x.participant_id
  ),
  co as (
    select c.participant_id, count(*)::int as n from participant_response_corrections c
    where c.study_id = p_study and c.created_at >= now() - interval '28 days' group by c.participant_id
  ),
  sig as (
    select o.participant_id, p360_participant_taking_part(o.status) as taking_part,
      array_remove(array[
        case when o.streak >= 3 then jsonb_build_object('code', 'missed_in_row', 'points', 3, 'text', format('Missed %s entries in a row', o.streak))
             when o.streak = 2 then jsonb_build_object('code', 'missed_in_row', 'points', 2, 'text', 'Missed 2 entries in a row') end,
        case when coalesce(w.closed14, 0) >= 3 and w.done14::numeric / w.closed14 < 0.7 then
          jsonb_build_object('code', 'low_completion', 'points', 2, 'text', format('Completed %s of %s entries in the last 14 days', w.done14, w.closed14)) end,
        case when coalesce(w.n_this, 0) >= 2 and coalesce(w.n_prev, 0) >= 2 and w.late_this - w.late_prev >= 0.25 then
          jsonb_build_object('code', 'getting_later', 'points', 1, 'text', 'Entries are being done later in the window than the week before') end,
        case when o.no_sync_flag then jsonb_build_object('code', 'no_sync', 'points', 2, 'text', 'No sync in 8 days') end,
        case when coalesce(al.n, 0) >= 2 then jsonb_build_object('code', 'alerts', 'points', 1, 'text', format('%s safety alerts in the last 14 days', al.n)) end,
        case when coalesce(co.n, 0) >= 2 then jsonb_build_object('code', 'corrections', 'points', 1, 'text', format('%s correction requests in the last 28 days', co.n)) end
      ], null) as rs
    from o
    left join w on w.participant_id = o.participant_id
    left join al on al.participant_id = o.participant_id
    left join co on co.participant_id = o.participant_id
  )
  select s.participant_id,
    case when s.taking_part then coalesce((select sum((r ->> 'points')::int) from unnest(s.rs) r), 0)::int else 0 end,
    case when not s.taking_part then 'none'
         when coalesce((select sum((r ->> 'points')::int) from unnest(s.rs) r), 0) >= 4 then 'at_risk'
         when coalesce((select sum((r ->> 'points')::int) from unnest(s.rs) r), 0) >= 2 then 'watch'
         else 'none' end,
    case when s.taking_part then coalesce(to_jsonb(s.rs), '[]'::jsonb) else '[]'::jsonb end
  from sig s;
end;
$$;

revoke execute on function p360_risk(uuid) from public, anon;
grant execute on function p360_risk(uuid) to authenticated;

commit;
