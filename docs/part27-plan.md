# Part 27 — Small "Must" gaps from the reviewed traceability

Requirements: USR-03, WFL-07, PLT-03, USR-01, STU-01, NAV-05/06/07, CCP-02, CCP-05, HLT-04, QC-06.
Migration `20261117000001_part27_must_gaps`.

## Decisions
- **D96 Trial Administrator as in the Baseline (USR-03).** Manages structure, plans and placeholders of the studies they
  belong to, reads documents, deletes documents and decides deletion requests (with the existing signature), sees the
  audit trail and runs quality checks. No longer uploads or submits documents (use a contributing role for that), no
  organisation-wide user administration, no QC approval. Site access stays with user administrators (it changes study
  memberships, which are organisation-wide). No user held the role when it changed.
- **D97 Overdue tasks are notified (WFL-07).** The daily job emails each person who can work an overdue task and can see
  its document, once per task, and adds an in-app notification. Due dates already feed health and timeliness.
- **D98 Header task badge and notifications (PLT-03).** The header shows the number of open tasks the user can act on
  (all studies) and a bell with their notifications (`user_notifications`: overdue tasks, finished exports), marked read
  by the user. Notifications never name a record the recipient cannot read (AZB-03).
- **D99 User list (USR-01).** A display name per user (set by the user or an administrator; audited) and an Export list
  (CSV) in User management.
- **D100 Studies carry product and sponsor code (STU-01).**
- **D101 Navigator (NAV-05/06/07).** Column picker with search, Show all, Hide all and Reset; a Links column (active
  links of the document); a density toggle; recent searches kept per user in the browser.
- **D102 Designated certifiers per study (CCP-02).** A study can list designated certifiers and require that only they
  certify copies; otherwise the owner or an approver may certify, as before. Changes need a reason and are audited.
- **D103 Certification in exports (CCP-05).** The ZIP metadata spreadsheet states each file's certified status, the
  certifier, time and meaning.
- **D104 Thresholds per study (HLT-04).** A health threshold can be set for one study; it overrides the organisation's.
- **D105 AI pre-QC flags on the QC task (QC-06).** The reviewer sees the flags recorded for the document at intake,
  with their pages, before deciding.

## Verification
`tests/integration/part27.test.ts`, `tests/e2e/part27.mjs`, plus the existing suites.
