# Part 39 — Readiness checklists per inspection type (HLT-07)

Requirement: HLT-07 (Could) "Readiness checklists per inspection type (e.g. sponsor, site), configurable."
Migration `20261202000001_part39_readiness_checklists`. Built on DEV 2026-10-22; not released.

## Decisions
- **D188 Templates per organisation.** `readiness_checklists` (name, inspection type: sponsor audit, regulatory
  inspection, site inspection, internal audit, other; description; active) with ordered `readiness_checklist_items`
  (text, guidance, optional TMF zone). People with `run_quality_checks` add and change them; everyone in the
  organisation reads them. Nothing is deleted: a checklist is switched off, an item is removed softly. Every change is
  audited by `structure_audit` with the reason given.
- **D189 Standard set.** "Add the standard checklists" installs four starting templates (sponsor audit, regulatory
  inspection, site inspection, internal audit) built from common inspection focus areas (ICH E6(R3) essential
  records, EMA/MHRA TMF expectations, FDA BIMO). They are a starting point the organisation edits; a name that already
  exists is skipped.
- **D190 Checks in a study.** Starting a check (`start_readiness_check`) copies the template's current items into
  `readiness_check_answers`, so later template edits never change a check already under way or done. Answers are
  Yes / No / N/A with a note; a "No" needs a note saying what is missing. Who answered and when is stamped by the
  database.
- **D191 Completion.** `complete_readiness_check` needs every item answered; the check becomes read-only and records
  the result (yes / no / N/A counts). Completed checks stay as evidence of the readiness review. Access: study access
  plus `run_quality_checks` to start, answer and complete; anyone with study access reads.
- **D192 Where.** A "Checklists" tab in TMF Health & Readiness (study level): the study's checks, start a check, answer
  and complete; a "Templates" view there for people who can manage them. Nothing changes in the Health score.

## Not in scope
Linking items to live Health findings, e-signature on completion, PDF export of a completed check (follow-ups).

## Verification
`tests/integration/part39.test.ts`, `tests/e2e/part39.mjs`, plus the existing suites.
