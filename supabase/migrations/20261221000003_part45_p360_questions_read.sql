-- Part 45: a participant may read the questions (and their version) of the questionnaires assigned to them.
-- instrument_items and instrument_versions had row-level security on and no policy, so nobody could read them and the
-- diary showed no questions. Only versions linked to the participant's own activities are visible. Staff access to
-- the questionnaire library comes with the study build part.
drop policy if exists "participant reads own questionnaire items" on instrument_items;
create policy "participant reads own questionnaire items" on instrument_items for select
  using (instrument_version_id in (
    select a.instrument_version_id from participant_activities a
    where a.participant_id in (select participant_self_ids())));

drop policy if exists "participant reads own questionnaire versions" on instrument_versions;
create policy "participant reads own questionnaire versions" on instrument_versions for select
  using (id in (
    select a.instrument_version_id from participant_activities a
    where a.participant_id in (select participant_self_ids())));
