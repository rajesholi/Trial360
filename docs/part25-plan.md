# Part 25 — Site-level access within a study (USR-06)

Baseline gap closed: **USR-06** (site-level access restriction). Migration `20261115000001_part25_site_access`.

## Decisions

- **D84 Restriction lives on the study membership.** `study_members.site_ids` (uuid[]): empty/null = the whole study
  (as before), otherwise the member reaches only those sites of the study. Set when access is granted or later in
  CRO access / study team, by administrators and TMF leads, with a reason (audited). The sites must belong to the study.
- **D85 What a site-restricted member sees.** Documents, placeholders, intake items and findings of their sites;
  plus study-level records and country-level records of the countries their sites are in (a monitor still needs the
  protocol and country approvals). Everything else in the study is invisible — it is not counted in the Navigator,
  health or reports either, because those run as the user.
- **D86 What a site-restricted member can file.** New documents (any channel: intake, signpost, template, import) and
  moving a document to another site or level must land on one of their sites. Study- and country-level documents stay
  read-only for them through this rule; workflow steps on visible documents are unchanged.
- **D87 Who is never restricted.** System Administrators, Sponsor Admins, TMF Leads and Super Users, and anyone with a
  whole-study access grant or a whole-study membership. One unrestricted membership row wins over restricted ones.
- **D88 One rule, enforced in the database.** `study_site_scope()` returns the member's sites (null = unrestricted);
  `site_scope_ok()` is added to the read policies of documents, document file versions, placeholders, intake items and
  findings and to the storage read check; `documents_site_scope_guard` checks writes. Annotations, renditions and
  document text already follow the documents policy.

## Verification
- `tests/integration/site-access.test.ts` (visibility per level, file versions and storage, placeholders, intake,
  findings, Navigator counts, write guard on all channels, unrestricted roles and rows, audit).
- `tests/e2e/site-access.mjs` (restrict a member to one site in CRO access; that member's Navigator).
