# Part 29 — Small gaps: column order, saved views, intake alias at creation, risk in metadata, AI summary with QC flags, test gaps

Requirements: NAV-05, NAV-09, STU-01, RSK-04, VWR-04, AZB-05, AZB-03, PLT-02.
Migration `20261119000001_part29_saved_views`.

## Decisions
- **D114 Column order (NAV-05).** The column picker lists the shown columns in their order with Move up / Move down;
  the grid and the CSV/Excel export follow that order. Kept per browser, like the other column choices.
- **D115 Saved views (NAV-09).** A user saves the current Navigator view (tree selections, status tile, level,
  current/historical, search, filters, sort, columns, density) under a name for a study. Views are private to the
  user, listed in a "Views" menu, applied in one click and removed (soft) by their owner. No other user can read
  them. Server timestamps only.
- **D116 Intake email alias at creation (STU-01).** New study asks for an optional intake email alias; the address is
  set through the existing intake-email route with the reason "Set when the study was created", so the same
  uniqueness check and audit apply. If the alias is taken, the study is still created and the message says so.
- **D117 Risk in metadata (RSK-04).** The document's metadata panel shows the risk impact (Core 3, Recommended 2,
  other 1) and the current risk score of its artifact at its location, with the explanation, for roles that can see
  risk. It is computed from the same model as Risk & oversight; nothing is stored.
- **D118 AI summary with QC flags (VWR-04).** The viewer's AI summary panel also shows the AI pre-QC flags recorded for
  the file and the key metadata it was summarised against; key points and flags with page numbers jump to that page.
  Flags are suggestions; the reviewer decides.
- **D119 Test gaps (AZB-03, AZB-05, PLT-02).** Tests prove: notifications and their emails reach only people who can
  read the record (AZB-03); link lists and the Navigator Links count leave out records the user cannot see (AZB-05,
  already enforced by the link read policy and the security-invoker view); the platform home shows the module
  launcher with TMF360 first (PLT-02).

## Verification
`tests/integration/part29.test.ts`, `tests/e2e/part29.mjs`, plus the existing suites.
