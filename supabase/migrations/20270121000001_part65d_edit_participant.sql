-- Part 65d: correct a participant's details in Site360 (name, email, phone, language) with a required reason.
-- Plan: docs/part65-plan.md. One function is the only path; it records what changed (from, to) and why in the
-- hash-chained Participant360 audit trail. The email can't change once the participant's Participant360 account exists
-- as a login (active or disabled): the login would not change with it. Server timestamps only.

begin;

create or replace function site360_update_participant(
  p_participant uuid, p_name text, p_email text, p_phone text, p_language text, p_reason text)
returns void
language plpgsql security definer set search_path = public as $$
declare
  p participants;
  v_name text := trim(coalesce(p_name, ''));
  v_email text := nullif(lower(trim(coalesce(p_email, ''))), '');
  v_phone text := nullif(trim(coalesce(p_phone, '')), '');
  v_lang text := coalesce(nullif(trim(p_language), ''), 'en');
  v_reason text := trim(coalesce(p_reason, ''));
  v_changes jsonb := '{}'::jsonb;
begin
  if auth.uid() is null or not p360_staff_can(p_participant) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if length(v_reason) < 3 or length(v_reason) > 1000 then raise exception 'reason_required' using errcode = 'P0001'; end if;
  if length(v_name) < 1 or length(v_name) > 200 or coalesce(length(v_phone), 0) > 40 or v_lang not in ('en', 'es') then
    raise exception 'bad_participant' using errcode = 'P0001';
  end if;
  if v_email is not null and (length(v_email) > 320 or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$') then
    raise exception 'bad_email' using errcode = 'P0001';
  end if;

  select * into p from participants where id = p_participant for update;

  if v_name is distinct from p.full_name then
    v_changes := v_changes || jsonb_build_object('name', jsonb_build_object('from', p.full_name, 'to', v_name));
  end if;
  if v_email is distinct from nullif(lower(trim(coalesce(p.email, ''))), '') then
    if exists (select 1 from p360_accounts a where a.participant_id = p.id and a.status in ('active', 'disabled')) then
      raise exception 'email_locked' using errcode = 'P0001';
    end if;
    v_changes := v_changes || jsonb_build_object('email', jsonb_build_object('from', p.email, 'to', v_email));
  end if;
  if v_phone is distinct from nullif(trim(coalesce(p.phone, '')), '') then
    v_changes := v_changes || jsonb_build_object('phone', jsonb_build_object('from', p.phone, 'to', v_phone));
  end if;
  if v_lang is distinct from coalesce(p.language_preference, 'en') then
    v_changes := v_changes || jsonb_build_object('language', jsonb_build_object('from', p.language_preference, 'to', v_lang));
  end if;
  if v_changes = '{}'::jsonb then raise exception 'no_change' using errcode = 'P0001'; end if;

  update participants set
    full_name = v_name,
    email = case when v_changes ? 'email' then v_email else participants.email end,
    phone = case when v_changes ? 'phone' then v_phone else participants.phone end,
    language_preference = v_lang,
    updated_at = now()
  where participants.id = p.id;

  perform p360_log(p.id, 'Participant details changed', 'staff',
                   jsonb_build_object('changes', v_changes, 'reason', v_reason), auth.uid(), jwt_email());
end;
$$;
revoke execute on function site360_update_participant(uuid, text, text, text, text, text) from public, anon;
grant execute on function site360_update_participant(uuid, text, text, text, text, text) to authenticated;

commit;
