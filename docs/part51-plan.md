# Part 51: Participant360 corrections (data change requests)

Phase 6 of `docs/participant360/plan.md` (D12). Status: **built on DEV 2026-11-26** (migration `20261228000001` on DEV only; integration 12/12, e2e 24/24).
Sources: EMA 2023 computerised systems guideline, Annex 5 (R01); eCOA and PRO Consortia (2023), *Best practice
recommendations for eCOA data changes*, JSCDM, doi:10.47912/jscdm.249.

## In plain English

A diary answer is never overwritten. If an answer is wrong (the participant tapped 8 instead of 3, or ticked "yes" by
mistake), someone raises a **correction request**:
- the **participant**, from their portal ("Report a mistake"), within a set number of days (default 7) after sending
  the entry; or
- **site staff**, from the participant's timeline, with a **source note**: when they spoke with the participant and
  what the participant said (the paper's required evidence).

Each request says which question, the correct answer, and **the date the participant noticed the mistake**. An
**Investigator** approves or rejects it with a reason, and can't approve a request they raised themselves. After
approval, every screen shows the corrected answer **next to the original**, with who, when and why. Nothing is deleted.
If the corrected answer meets a safety rule, an alert is raised (Part 50).

**My recommendation:** approve as written. Two choices I made:
1. **All answer changes need an Investigator's approval.** The paper calls patient-entered answers "critical data";
   only the investigator or a delegate may change them, and the sponsor never can. Coordinators raise and document;
   Investigators decide.
2. **No answer changes after the time limit from the participant's side**; site staff can still raise one later, but
   the request is marked **late** and needs the reason it wasn't raised in time (the paper: "corrections should not be
   done at a much later stage without good reason and justification").

## Decisions

| # | Decision | Why |
|---|---|---|
| P51-1 | `participant_response_corrections` becomes the request table: response, participant, study, changes (question → correct answer), full corrected answers, reason, raised by (participant or staff, who), source note (staff), date noticed, status pending → approved / rejected / withdrawn, decided by, when, decision reason, late flag. Append-only except the decision. RLS on; writes only through functions. | D12; JSCDM minimum fields. |
| P51-2 | **Participant request**: own completed entry, within the study's limit (default 7 days after it was received), one pending request per entry, the corrected answers pass the questionnaire's checks, note required. EN/ES. | R01 Annex 5; JSCDM. |
| P51-3 | **Staff request** (Coordinator, Investigator): source note required (date and time of the conversation and what was said); late requests need a late reason. | JSCDM principle 7. |
| P51-4 | **Decision**: Investigator with study access; not the requester; reject needs a reason; approval may add a note. | D12; four eyes. |
| P51-5 | **What people see**: timeline and portal show the corrected answer with "was X, corrected on DATE"; the original is never hidden. Exports later use the corrected value with a corrected flag (Phase 8). | JSCDM principle 4. |
| P51-6 | **Safety**: on approval, the corrected answers are checked against the study's alert rules (Part 50). | D14. |
| P51-7 | **Study setting** `correction_days` (1 to 60, default 7), set by an Investigator. | D12 "time limit per study". |
| P51-8 | **Screens**: Site360 Follow-up page gets a "Corrections" section (pending first) and "Request correction" on completed entries in the timeline; the portal gets "Report a mistake" on recent entries and shows corrected answers. | O2. |

## Not in this part
- Changing dates, times or which participant an entry belongs to (the paper's "procedural" changes): rare, and done
  by the service provider with documentation; logged separately if a client needs it.
- Participant signature on the request (the paper prefers it, doesn't require it); the portal login is the identity.

## Steps
1. **SQL** `supabase/migrations/20261228000001_part51_p360_corrections.sql` (DEV first, then PROD).
2. **API** `app/api/v1/p360/corrections` (participant and staff raise, staff list and decide, settings).
3. **Screens** as P51-8.
4. **Tests**: integration (participant within limit only, own entry only, one pending per entry, answers checked;
   staff need a source note, late needs a reason; Coordinator can't decide; requester can't approve own; reject needs
   a reason; original unchanged; corrected value shown; approval raises a safety alert when a rule is met; audit chain)
   and e2e (participant reports a mistake, Investigator approves, timeline shows both values).

## What changes and impact
- **Database:** columns on the unused `participant_response_corrections` table (0 rows), a small study settings
  table, functions. No change to stored answers.
- **Site360:** Corrections section and timeline action on the Follow-up page.
- **Participants:** "Report a mistake" on recent entries.
