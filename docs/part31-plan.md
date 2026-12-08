# Part 31 — Study Story (mind map of each site's startup, with its evidence)

A new TMF360 panel that shows the study as a story: Study → Country → Site → Event → Supporting documents.
Users see where each site's story is incomplete or out of order, and link the TMF document that completes it.
Mockup reviewed with the owner on 2026-10-11 (Artifact "Study Story").
Migration `20261121000001_part31_study_story`.

## What changes
- **Database (DEV first, then PROD):** four site milestone types; two reference tables (`story_steps`,
  `story_step_artifacts`, migration-only like `milestone_types`); one function `story_expect` (ensures the
  placeholder for a story requirement). No new evidence or event table.
- **API:** `GET /studies/:id/story`, `POST /studies/:id/story/link`, `POST /studies/:id/story/unlink`,
  `POST /studies/:id/story/expect`. Logic in `lib/api/story.ts` (pure status/sequence functions + loader).
- **UI:** `app/platform/StudyStory.tsx` (mind map + side panel), sidebar item "Study Story"; Document Intake
  accepts a preset (artifact + level) for files received from the story.
- **Tests:** `tests/unit/story.test.ts`, `tests/integration/part31.test.ts`, `tests/e2e/part31.mjs`.

## Decisions
- **D122 The story is a view, not a second record.** Events are not stored. Each event is computed from the study
  structure (countries, sites), the expected date of its milestone (`milestones.planned_date`) and its evidence.
  Evidence for a required artifact at a scope is the expected-artifact **placeholder** for that artifact at that
  scope (Part 8a) and the document that fulfils it. Linking, unlinking, auto-matching on filing, completeness and
  the audit trail are therefore the existing placeholder ones; the story never writes documents.
- **D123 Steps follow the TMF Reference Model 3.3.1** (stored by artifact unique ID; numbers resolved through the
  study's taxonomy version):

  | # | Event | Level | Required evidence | Depends on |
  |---|---|---|---|---|
  | 1 | Feasibility Assessment | site | 05.01.03 Feasibility Documentation | — |
  | 2 | Site Selection | site | 05.01.04 Pre Trial Monitoring Report | Feasibility |
  | 3 | Site Contract | site | 05.02.12 Clinical Trial Agreement (05.02.14 Other Financial Agreement optional) | Selection |
  | 4 | Regulatory Approval | **country** | 03.01.02 Regulatory Authority Decision | — |
  | 5 | Ethics Approval | site | 04.01.02 IRB or IEC Decision | — |
  | 6 | Site Initiation Visit | site | 05.03.01 Trial Initiation Monitoring Report, 05.03.03 Site Evidence of Training | Contract, Regulatory, Ethics |
  | 7 | Site Activation | site | 05.02.17 IP Site Release Documentation | Initiation Visit, Regulatory, Ethics |
  | 8 | First Patient Enrolled | site | 05.04.10 Subject Identification Log | Activation, Regulatory, Ethics |

  Feasibility comes before selection (real order; the original brief had them reversed). Regulatory approval is
  recorded once per country and every site in that country shows it. New milestone types: SITE_FEASIBILITY,
  SITE_CONTRACT, SITE_ETHICS_APPROVAL, SITE_INITIATION_VISIT (the others exist). An artifact the study has
  switched off in TMF Configuration is shown as "Not used in this study" and does not count.
- **D124 Status comes from the documents.** Completed = every required document is Final (Approved/Archived).
  Delayed = not completed and the expected date has passed. In progress = at least one document linked.
  Expected = nothing yet. The completion date is the latest effective date of its required documents.
- **D125 Linking.** "Link document" lists live documents of that artifact at that level; the API ensures the
  placeholder (`story_expect`) and links with `link_placeholder` (reason required, `edit_study`). "Unlink" =
  `link_placeholder(null, reason)`. Both are audited by the placeholder trigger. Linking a document never changes it.
  A new placeholder can match the chosen document by itself (artifact + level); the link then changes no audited
  field, so the API writes `placeholders.link_confirmed` with the person's reason. The event panel shows these
  entries (`GET /story/history`, read as the user, so only roles that may read the audit trail see them).
- **D126 Suggested links.** A filed document of the right artifact at the right level that no expected artifact
  claims yet is shown on the requirement as "Found in the TMF"; one click confirms the link. A person always confirms.
- **D127 Sequence checks.** Using effective dates, the story flags a document that is dated before the documents
  its event depends on were completed (e.g. an initiation visit report dated before the IRB decision) and a
  prerequisite that expired before the dependent event. These are derived on read, like health findings, and are
  not written to the audit trail. Documents without an effective date are skipped and said so. An event that started
  while a prerequisite has no Final document is listed under "needs attention", not "out of order": red is kept
  for real conflicts between dates.
- **D128 Upload from the story.** "Upload new" ensures the placeholder, then opens Document Intake with the artifact
  and level preset for files received in that visit. Filing the document fulfils the placeholder automatically.
- **D129 Access.** Reading follows the existing RLS (study access, Part 25 site restrictions: a restricted user sees
  only their sites). Linking, unlinking, expecting and changing expected dates need `edit_study`. Read-only roles
  (Auditor, Inspector, Super User…) see the story without actions.

`story_steps` and `story_step_artifacts` have no `org_id`: like `milestone_types` and the taxonomy tables they are
global reference data, readable by signed-in users and changed only by migration.

## Not in this part
Exported site narrative (PDF), amendment events, assigning a gap to a person, as-of time travel, organisation-defined
journeys, sequence findings in TMF Health. Candidates for Part 32.

## Verification
Unit tests for status and sequence rules; integration tests (401, other organisation, read-only role forbidden,
link → Completed, unlink with reason, history, restricted site user); browser e2e of link from the mind map; IQ check rows.

DEV results (2026-10-12): unit 38/38 (story 10/10); integration part31 9/9 plus placeholders, milestones,
document-intake, site-access, route-security 71/71; e2e `tests/e2e/part31.mjs` 8/8; IQ check 236 PASS;
`scripts/pre-commit-check.sh` all passed. PROD (2026-10-12): dry run, migration applied, IQ check 236 PASS, released in d11e10f.
