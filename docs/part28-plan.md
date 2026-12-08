# Part 28 — Oversight sampling, document step plans, group tasks, health drill-down and trends, signature matrix, node menu

Requirements: OVS-02, OVS-03, OVS-04, WFL-03, WFL-06, HLT-03, HLT-06, SIG-04, STU-05.
Migration `20261118000001_part28_oversight_plans_matrix`.

## Decisions
- **D106 Oversight selection and sampling (OVS-02/03).** An oversight activity records its rationale type (planned or ad
  hoc), description, review duration and selection criteria: zones, artifacts, levels, countries, sites and statuses
  (Final by default), plus a sample percentage. "Check targeted artifacts" shows how many documents match and how many
  the sample takes, before anything is created.
- **D107 Initiate oversight (OVS-04).** Initiating draws the sample at random from the matching documents and records it
  as one review task per document, shared among the assignees in turn, due after the review duration. A reviewer
  records "no issue" or "finding" with a comment; a finding raises a query on the document. The activity can be
  completed (with its signature) only when every review is done and every query is closed. Drawn samples, reviews and
  queries are kept; nothing is deleted.
- **D108 Step plan per document (WFL-03).** Before filing, the Define timeline step shows the File Plan steps the
  document will follow (type, role, days) and lets the indexer adjust roles and durations for this document. The plan
  is stored on the intake item and the document and used when the document is submitted. "Sync with File Plan" clears
  the document's own plan so the current File Plan applies again (Draft documents only; audited). Roles must still be
  able to do the step.
- **D109 Group tasks show each member's outcome (WFL-06).** For a task assigned to a role, the task screen lists every
  member who could work it: who completed it and with what outcome, and that it was closed for the others.
- **D110 Health drill-down by taxonomy (HLT-03).** TMF Health adds a breakdown by zone and artifact (completeness,
  missing, expected, incomplete) under the same filters, with a link to the Navigator for the records.
- **D111 Trends per country and site (HLT-06).** Daily snapshots also store each country's and site's figures; the trend
  view can show the study, a country or a site.
- **D112 Signature matrix as configuration (SIG-04).** `signature_matrix` lists every signed or attested action with
  its control (electronic signature or attestation) and meaning. It is reference data changed only by migration
  (change control); QC decisions remain switchable per organisation between attestation and signature. The matrix is
  shown in QC settings.
- **D113 Node menu (STU-05).** Country and site nodes in the Navigator's My Trial tree have a menu: Change state (with a
  reason; Deactivate for sites), Add expected artifact, Add contact and Manage access (opening those panels).

## Verification
`tests/integration/part28.test.ts`, `tests/e2e/part28.mjs`, plus the existing suites.
