# OQ report — 2026-10-14 (re-run)

| Item | Value |
|---|---|
| Result | **FAIL** |
| Started (UTC) | 2026-10-14T17:55:10.664Z |
| Test files | 250 suites in 67 files |
| Tests | 626 total · 625 passed · 1 failed · 0 skipped |
| Environment | Unit tests (local) and integration tests against the DEV Supabase project (ikjusswwskrkjwxovgza) |
| Code version | 8a0356f |

> **Re-run after the fix for DEV-2026-10-14-01** (same date, code 8a0356f).
>
> - **DEV-2026-10-14-01: closed.** In this full run the Health test passed in 2,637 ms; it had timed out at
>   30,000 ms before the fix. The reference-study drill-down passed in 12,637 ms.
> - **New: DEV-2026-10-14-02 (open, Minor).** `authorization-boundaries.test.ts` › "control: the study lead sees the
>   same channels" failed: the study lead got HTTP 500 from Health, late in the run. Re-run alone twice on the same code
>   and database, the file passed 7/7, with Health returning 200.
>
> DEV query statistics (cumulative, so they may include earlier runs) show stalls across unrelated statements: a primary-key read of `studies` peaked at
> 5,655 ms (mean 8 ms), and a user delete peaked at 9,483 ms. Signed-in requests on DEV have an 8-second statement
> timeout, so a request that lands in a stall fails. The suspected cause is DEV database capacity under the full
> suite's load, not a product fault. It is still to be confirmed.

Executed by: ____________________  Reviewed by (QA): ____________________  Date: __________

## Results by file

### tests/unit/api-http.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| errorResponse › maps [Error: Sign in required] to status 401 | passed | 133 |
| errorResponse › maps [Error: You do not have permission for this action] to status 403 | passed | 1 |
| errorResponse › maps [Error: Not found] to status 404 | passed | 1 |
| errorResponse › maps [Error: bad] to status 400 | passed | 1 |
| errorResponse › hides internal error details | passed | 9 |
| errorResponse › includes details only when given | passed | 4 |
| handle › passes successful responses through | passed | 13 |
| handle › turns thrown ApiErrors into responses | passed | 2 |
| parseBody › returns validated data | passed | 11 |
| parseBody › rejects malformed JSON with 400 | passed | 5 |
| parseBody › reports which field failed | passed | 4 |
| bearerToken › reads a bearer token | passed | 2 |
| bearerToken › is case-insensitive about the scheme | passed | 1 |
| bearerToken › returns null without a header | passed | 1 |
| bearerToken › returns null for other schemes | passed | 1 |

### tests/unit/csv.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| csv › parses quoted fields, escaped quotes, CRLF and a BOM | passed | 9 |
| csv › keeps line breaks inside quotes | passed | 1 |
| csv › maps rows to records by normalised headers | passed | 1 |
| csv › writes CSV safely (quotes, formula injection) | passed | 1 |

### tests/unit/office-preview.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| Word preview › keeps headings, emphasis, list items, tables and order; skips deleted text and field codes | passed | 47 |
| Excel preview › reads shared strings, numbers as text, booleans, inline strings and dates, in their cells | passed | 50 |
| PowerPoint preview › lists each slide's text in slide order | passed | 16 |
| limits › refuses legacy formats and very large unpacked files | passed | 1743 |

### tests/unit/password-check.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| passwordMatches › wrong credentials are a failed attempt | passed | 9 |
| passwordMatches › a rate limit throws rate_limited instead of counting | passed | 2 |
| passwordMatches › any other provider error throws | passed | 6 |
| passwordMatches › the right password returns the user and tokens | passed | 1 |

### tests/unit/resend-inbound.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| Resend webhook signature (Part 32d, D139) › accepts a correct signature, also among several | passed | 73 |
| Resend webhook signature (Part 32d, D139) › rejects a changed body, wrong secret, missing headers, other versions and old timestamps | passed | 9 |
| fetchReceivedEmail › maps the received email and its attachments, leaving inline images out | passed | 31 |

### tests/unit/story.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| docLabel / isoDay › maps statuses | passed | 6 |
| docLabel / isoDay › reads ISO dates only | passed | 1 |
| event status (D124) › is Completed when every required document is Final; the optional one does not block | passed | 6 |
| event status (D124) › is Delayed once the expected date passes, In Progress before that, Expected with nothing linked | passed | 91 |
| event status (D124) › shows the country's regulatory approval on each site | passed | 2 |
| event status (D124) › is Not used when the study switched the artifact off | passed | 3 |
| suggested links (D126) › suggests an unclaimed document of the right artifact at the right site, never one at another site | passed | 3 |
| sequence checks (D127) › flags a visit report dated before the ethics decision | passed | 3 |
| sequence checks (D127) › flags a prerequisite that expired before the event, and a prerequisite with no Final document | passed | 7 |
| sequence checks (D127) › is clean when the order is right, and counts undated documents instead of guessing | passed | 2 |

### tests/unit/titlepattern.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| title patterns (IDX-06) › fills tokens and keeps the text around them | passed | 9 |
| title patterns (IDX-06) › drops the text in front of an empty token | passed | 3 |
| title patterns (IDX-06) › takes the first token with a value in {a/b} | passed | 1 |
| title patterns (IDX-06) › uses the default pattern when there is none and reads extra fields | passed | 1 |
| title patterns (IDX-06) › returns an empty string when nothing has a value | passed | 1 |

### tests/unit/trust-check.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| trust question bank check (Part 32, D132) › accepts an Available answer backed by a verified requirement and an existing file | passed | 8 |
| trust question bank check (Part 32, D132) › fails an Available answer that cites a requirement which is not built (mutation) | passed | 2 |
| trust question bank check (Part 32, D132) › lets Partial and Planned answers cite unfinished requirements | passed | 1 |
| trust question bank check (Part 32, D132) › fails missing evidence files, unknown requirements and Available without evidence | passed | 1 |
| trust question bank check (Part 32, D132) › needs a future planned date for Planned answers | passed | 1 |
| trust question bank check (Part 32, D132) › rejects bad ids, duplicates, unknown domains/statuses and client names | passed | 12 |
| trust question bank check (Part 32, D132) › warns when an answer has not been verified for 180 days | passed | 1 |
| trust question bank check (Part 32, D132) › summarises counts, owner actions and plans | passed | 2 |
| trust question bank check (Part 32, D132) › drafts a client response: weakest status wins, internal evidence and owners stay out (32c) | passed | 4 |
| trust question bank check (Part 32, D132) › the real bank is valid against the current traceability matrix | passed | 1469 |

### tests/integration/account-security.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| user_roles: no self-escalation or cross-tenant changes › a user cannot make themselves System Administrator | passed | 467 |
| user_roles: no self-escalation or cross-tenant changes › a user cannot move themselves into another organisation | passed | 324 |
| user_roles: no self-escalation or cross-tenant changes › a user without a role cannot join an existing organisation as admin | passed | 135 |
| user_roles: no self-escalation or cross-tenant changes › but can become the first member of an organisation they just created (setup flow) | passed | 543 |
| user_roles: no self-escalation or cross-tenant changes › an admin of another organisation cannot change these users | passed | 262 |
| user_roles: no self-escalation or cross-tenant changes › a TMF Lead cannot promote someone to administrator | passed | 302 |
| user_roles: no self-escalation or cross-tenant changes › an admin can manage users in their own organisation | passed | 362 |
| user_roles: no self-escalation or cross-tenant changes › users can still edit their own name | passed | 139 |
| retired endpoints › the old invite route no longer creates users or resets passwords | passed | 132 |
| retired endpoints › the old notify route no longer sends email | passed | 2 |
| invitations › anonymous callers and roles without invite rights are refused | passed | 441 |
| invitations › a TMF Lead cannot invite an administrator | passed | 435 |
| invitations › existing members cannot be re-invited (no password or role takeover) | passed | 1072 |
| invitations › an admin invites a new person into their own organisation | passed | 968 |
| invitations › only that organisation's managers can see the invitation | passed | 305 |
| invitations › the link shows who it is for; bad links are rejected | passed | 329 |
| invitations › accepting sets the invitee's own password and joins the right organisation, once | passed | 1305 |
| invitations › expired links cannot be used | passed | 868 |
| notifications › anonymous callers are refused | passed | 3 |
| notifications › go only to opted-in members of the organisation who can access the study | passed | 596 |
| notifications › a user cannot trigger notifications about another organisation's document | passed | 412 |
| notifications › the recipient list cannot be read for a study the caller cannot access | passed | 262 |

### tests/integration/ai-recommendations.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| switches (AI-07) › classification is on by default; the rest are off until an admin switches them on with a reason | passed | 7513 |
| switches (AI-07) › switching classification off stops it | passed | 5492 |
| recommendations with provenance (AI-01..06) › classification keeps only the study's record types, top 3, with model, version and evidence | passed | 3555 |
| recommendations with provenance (AI-01..06) › metadata comes with the page and text it was found in; bad dates are dropped, not guessed | passed | 1018 |
| recommendations with provenance (AI-01..06) › pre-QC flags are recorded as flags only | passed | 1007 |
| recommendations with provenance (AI-01..06) › recommendations can't be written or changed by users | passed | 421 |
| recommendations with provenance (AI-01..06) › a dismissed flag is rejected and audited; another organisation can't decide | passed | 1549 |
| recommendations with provenance (AI-01..06) › filing settles the rest: a different record type is 'modified', changed metadata 'modified' | passed | 3885 |
| recommendations with provenance (AI-01..06) › accepting the top suggestion unchanged settles as 'accepted' | passed | 6138 |
| recommendations with provenance (AI-01..06) › the log summarises decisions for oversight | passed | 955 |
| content duplicates (AI-04) and summary (AI-05) › finds a near-duplicate Final document by its text, without calling the model | passed | 5265 |
| content duplicates (AI-04) and summary (AI-05) › summarises a document once per file version | passed | 6429 |

### tests/integration/ai-routes.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| guarded routes › /api/chat refuses anonymous and invalid sessions | passed | 591 |
| guarded routes › /api/classify refuses anonymous and invalid sessions | passed | 159 |
| guarded routes › /api/trinity/extract-identity refuses anonymous and invalid sessions | passed | 142 |
| guarded routes › /api/trinity/inspect refuses anonymous and invalid sessions | passed | 137 |
| guarded routes › /api/trinity/validate refuses anonymous and invalid sessions | passed | 179 |
| guarded routes › /api/vault/extract refuses anonymous and invalid sessions | passed | 157 |
| guarded routes › /api/export/excel refuses anonymous and invalid sessions | passed | 129 |
| guarded routes › /api/export/pdf refuses anonymous and invalid sessions | passed | 136 |
| guarded routes › /api/export/word refuses anonymous and invalid sessions | passed | 132 |
| guarded routes › a signed-in user gets past the guard (export builds a file without calling AI) | passed | 465 |
| research360 › anonymous visitors cannot use the AI regulatory mode | passed | 25 |
| research360 › anonymous publication search never reaches the AI | passed | 4 |

### tests/integration/amendments.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| registering an amendment › lists Final protocol documents that are not registered yet | passed | 2773 |
| registering an amendment › only study editors register; only Final protocol or amendment documents qualify | passed | 2694 |
| registering an amendment › cascades one acknowledgement to every selected, qualified or active site | passed | 2775 |
| registering an amendment › tables cannot be written directly | passed | 99 |
| site acknowledgement and re-consent › a site contact acknowledges for their own site only | passed | 3328 |
| site acknowledgement and re-consent › a CRA without site contact role cannot acknowledge | passed | 1302 |
| site acknowledgement and re-consent › re-consent progress is recorded and audited | passed | 1369 |
| site acknowledgement and re-consent › sites past the effective date without acknowledging are overdue | passed | 3380 |

### tests/integration/api-me.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| GET /api/v1/me › rejects requests without a token | passed | 12 |
| GET /api/v1/me › rejects a forged token | passed | 118 |
| GET /api/v1/me › rejects a user with no active role | passed | 282 |
| GET /api/v1/me › returns identity, org, role and permissions | passed | 502 |
| GET /api/v1/me › scopes permissions to the role | passed | 460 |

### tests/integration/authorization-boundaries.test.ts — FAIL
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| authorization boundaries by persona (AZB-01..12) › removed user: every study channel refuses and reveals nothing | passed | 6397 |
| authorization boundaries by persona (AZB-01..12) › removed user: the document, its file link and its audit rows are not reachable | passed | 1157 |
| authorization boundaries by persona (AZB-01..12) › no study access: every study channel refuses and reveals nothing | passed | 6676 |
| authorization boundaries by persona (AZB-01..12) › no study access: the document, its file link and its audit rows are not reachable | passed | 1665 |
| authorization boundaries by persona (AZB-01..12) › other organisation: every study channel refuses and reveals nothing | passed | 6440 |
| authorization boundaries by persona (AZB-01..12) › other organisation: the document, its file link and its audit rows are not reachable | passed | 1354 |
| authorization boundaries by persona (AZB-01..12) › control: the study lead sees the same channels | failed | 25636 |

### tests/integration/bulk-import.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| study import › offers a template and is limited to study administrators | passed | 747 |
| study import › the dry run reports every problem by line and imports nothing | passed | 1227 |
| study import › imports clean rows with normalised phase and status | passed | 1202 |
| site import › validates countries, studies, site codes and PI details | passed | 742 |
| site import › imports sites into the study with their country, institution and PI, all or nothing | passed | 2559 |
| site import › other organisations' studies are not found | passed | 519 |

### tests/integration/bulk-indexing.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| bulk indexing (IDX-02, STG-09) › roles without upload rights cannot act; at least one field is required | passed | 881 |
| bulk indexing (IDX-02, STG-09) › applies common metadata to every selected item and leaves others alone | passed | 1309 |
| bulk indexing (IDX-02, STG-09) › files the selected items, reporting each one (unindexed items fail with the reason) | passed | 7003 |
| bulk indexing (IDX-02, STG-09) › rejects the selected items with one reason | passed | 1897 |

### tests/integration/certified-copies.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| certified copies (CCP-01..06, REG-09) › the mark can't be set directly | passed | 242 |
| certified copies (CCP-01..06, REG-09) › every verification must be confirmed; an electronic duplicate needs the matching source hash | passed | 2584 |
| certified copies (CCP-01..06, REG-09) › a CRA who is neither owner nor approver may not certify; a wrong password is refused | passed | 2253 |
| certified copies (CCP-01..06, REG-09) › the owner certifies: signature bound to the file hash, source and method recorded, record marked | passed | 2393 |
| certified copies (CCP-01..06, REG-09) › the same file version can't be certified twice, and certifications are append-only | passed | 1238 |

### tests/integration/cro-access.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| study_members security › a CRA cannot give themselves access to another study | passed | 408 |
| study_members security › memberships are not visible to other organisations | passed | 150 |
| study_members security › other organisations cannot change or delete memberships | passed | 401 |
| study_members security › memberships cannot be deleted in a sponsor organisation, even by a lead | passed | 126 |
| study_members security › the study list shows only the studies a user can access | passed | 398 |
| CRO access › only user managers can grant CRO access | passed | 295 |
| CRO access › grants an existing organisation member access to one more study, for a CRO, until a date | passed | 2367 |
| CRO access › rejects end dates in the past and people who already see every study | passed | 1309 |
| CRO access › revoking access ends it immediately and is audited | passed | 901 |
| CRO access › expired access stops counting without anyone acting | passed | 7733 |
| CRO access › invites a new CRO person straight into one study | passed | 4212 |

### tests/integration/document-access.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| creating documents › needs access to the study | passed | 388 |
| creating documents › needs upload permission | passed | 1448 |
| changing documents › a CRA can submit for QC but not approve | passed | 1426 |
| changing documents › an administrator approves through the QC task, not by editing the document | passed | 1126 |
| changing documents › an auditor can comment but not edit | passed | 538 |
| changing documents › a CRA cannot delete; an administrator can, and can restore | passed | 1397 |
| changing documents › documents cannot be moved to another study | passed | 235 |
| study access grants › users cannot grant themselves access to a study | passed | 225 |
| study access grants › administrators can grant access | passed | 531 |
| stored files › cannot be overwritten | passed | 2417 |

### tests/integration/document-intake.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| receiving files › registers a stored file and verifies it on the server | passed | 2820 |
| receiving files › flags a file stored under the wrong hash | passed | 3356 |
| receiving files › refuses paths outside the study's folder | passed | 653 |
| receiving files › refuses roles without upload rights and other organisations | passed | 992 |
| receiving files › users can't mark an item verified or filed themselves | passed | 235 |
| receiving files › needs an artifact before filing | passed | 783 |
| receiving files › indexes the item | passed | 730 |
| receiving files › files it as a Draft TMF document with a verified first version | passed | 3122 |
| receiving files › can't be filed twice or changed after filing | passed | 1432 |
| duplicate checks (Part 5b) › blocks a file that is already Final in the study | passed | 3771 |
| duplicate checks (Part 5b) › warns on the same file name and still allows filing | passed | 4290 |
| duplicate checks (Part 5b) › warns when the same file is in the TMF but not Final | passed | 1752 |
| duplicate checks (Part 5b) › re-checks at filing: a match approved after receipt blocks filing | passed | 3090 |
| duplicate checks (Part 5b) › users can't clear a duplicate flag themselves | passed | 120 |
| rejecting › needs a reason and closes the item | passed | 3704 |

### tests/integration/fields-annotations.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| field rules (RM-06) › only administrators and TMF leads define them, with a reason | passed | 2106 |
| field rules (RM-06) › values are checked against the field type | passed | 592 |
| field rules (RM-06) › an item missing required fields cannot be filed; once complete it files with its values | passed | 6901 |
| field rules (RM-06) › Submit for QC refuses a document whose required fields were emptied | passed | 3959 |
| reviewer annotations (VWR-03) › reviewers pin notes to a page position; others cannot add | passed | 5360 |
| reviewer annotations (VWR-03) › are invisible to other organisations and cannot be written or deleted directly | passed | 5473 |
| reviewer annotations (VWR-03) › are resolved, never removed, and the history is audited | passed | 1868 |

### tests/integration/file-versions.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| file versions › records version 1 when a document is created with a file | passed | 1521 |
| file versions › records a new version when the file is replaced, keeping the old one | passed | 1383 |
| file versions › cannot be changed or removed by users | passed | 729 |
| file versions › locks the file of an approved document | passed | 1915 |
| integrity check › verifies a file whose stored bytes match its hash | passed | 1360 |
| integrity check › catches a file stored under someone else's hash | passed | 1676 |
| integrity check › reports a missing file | passed | 1753 |
| integrity check › is not available for documents the caller can't see | passed | 494 |

### tests/integration/full-text-search.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| full-text search (NAV-07) › extracts PDF and Word text; a scan without a text layer is recorded as no text | passed | 158 |
| full-text search (NAV-07) › finds a document by words inside it, with a highlighted snippet | passed | 2972 |
| full-text search (NAV-07) › title search is unchanged when the option is off | passed | 913 |
| full-text search (NAV-07) › never reveals documents the caller cannot open | passed | 947 |
| full-text search (NAV-07) › users cannot write the index | passed | 119 |

### tests/integration/health.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| rules and findings › opening Health runs the rules and returns the five dimensions side by side | passed | 2637 |
| rules and findings › each finding names the records, the rule version and its priority factors | passed | 1941 |
| rules and findings › continuous: fixing the problem resolves the finding the next time Health is opened | passed | 9048 |
| rules and findings › a forced assessment is audited; re-running doesn't duplicate findings | passed | 2896 |
| rules and findings › findings can be accepted with a reason and assigned; others can't see them | passed | 12509 |
| indicators, thresholds and drill-down › thresholds are per organisation, validated, and change the status | passed | 5890 |
| indicators, thresholds and drill-down › drill-down rows exist for study, country and site | passed | 983 |
| indicators, thresholds and drill-down › the trend shows each day's snapshot in date order (HLT-06, study level) | passed | 1682 |
| indicators, thresholds and drill-down › the daily job needs its secret | passed | 20 |

### tests/integration/hierarchy.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| countries reference › lists ISO countries with region and regulator | passed | 582 |
| countries reference › is read-only for users | passed | 125 |
| countries reference › a study country must be a real country code | passed | 755 |
| site institutions and enrollment › a site organisation carries city, address and institution type | passed | 1405 |
| site institutions and enrollment › sites carry target and actual enrollment; only study editors can change them | passed | 4462 |
| site institutions and enrollment › enrollment changes are audited | passed | 1321 |
| hierarchy rollup › rolls sites, enrollment, completeness and dates up to the country and study | passed | 943 |
| hierarchy rollup › is invisible to other organisations | passed | 443 |

### tests/integration/inspection.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| creating sessions (INS-01) › needs invite_users; a CRA cannot create a session | passed | 431 |
| creating sessions (INS-01) › another organisation cannot see the study's sessions | passed | 1188 |
| creating sessions (INS-01) › returns the link and code once and stores only hashes, unreadable to users | passed | 1744 |
| creating sessions (INS-01) › rejects scope ids from another study and AI being switched on | passed | 201 |
| inspector access and scope (INS-02/03) › a wrong access code is refused and logged; the right one signs in | passed | 454 |
| inspector access and scope (INS-02/03) › an unknown link is refused | passed | 84 |
| inspector access and scope (INS-02/03) › by default lists only current Final documents of this study | passed | 432 |
| inspector access and scope (INS-02/03) › documents outside the scope are not found, through every endpoint | passed | 1613 |
| inspector access and scope (INS-02/03) › narrows by site, country and taxonomy node | passed | 3757 |
| inspector access and scope (INS-02/03) › logs searches, views and page view time (INS-08) | passed | 1312 |
| inspector access and scope (INS-02/03) › the activity log is append-only | passed | 104 |
| downloads, versions and audit trail (INS-02/06) › view only: viewing works, download and print are refused | passed | 1721 |
| downloads, versions and audit trail (INS-02/06) › watermark: the download is a stamped copy and is logged | passed | 2244 |
| downloads, versions and audit trail (INS-02/06) › version history and audit trail only when the session includes them | passed | 2909 |
| request queue (INS-07) and live view (INS-09) › the inspector asks, the study team answers and extends the scope | passed | 3563 |
| request queue (INS-07) and live view (INS-09) › an answer cannot attach a document from another study | passed | 1343 |
| request queue (INS-07) and live view (INS-09) › the inspection log exports as Excel and is audited | passed | 1821 |
| access always expires (INS-01 business rule) › ending a session signs the inspector out; the change is audited with its reason | passed | 1737 |
| access always expires (INS-01 business rule) › an expired session is refused | passed | 938 |
| access always expires (INS-01 business rule) › ten wrong codes lock the session until the study team extends it | passed | 2538 |
| access always expires (INS-01 business rule) › a CRA cannot end or extend a session | passed | 931 |

### tests/integration/intake-email.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| intake email (STG-02/03) › leads set the address and allow-list (with reasons); a CRA cannot | passed | 4898 |
| intake email (STG-02/03) › refuses unsigned, wrongly signed and stale calls | passed | 11 |
| intake email (STG-02/03) › an allowed sender's attachments become intake items with sender, subject and received date | passed | 1637 |
| intake email (STG-02/03) › the same message is processed once | passed | 208 |
| intake email (STG-02/03) › refuses a sender not on the allow-list and logs it | passed | 1262 |
| intake email (STG-02/03) › a switched-off address ignores mail; users can't forge an emailed item | passed | 1168 |

### tests/integration/isf-artifact-config.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| isf_artifact_config › lets a site coordinator add settings, stamped by the server | passed | 245 |
| isf_artifact_config › stamps disabling with server time and the signed-in user | passed | 373 |
| isf_artifact_config › rejects a duplicate zone | passed | 195 |
| isf_artifact_config › lets study members read but not change settings | passed | 460 |
| isf_artifact_config › hides settings from other organisations | passed | 228 |

### tests/integration/isf-audit-chain.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| isf_audit_trail › chains entries and stamps time and actor from the server | passed | 683 |
| isf_audit_trail › cannot be edited or deleted by users | passed | 283 |
| isf_audit_trail › refuses edits even with full database access, so the chain stays valid | passed | 242 |
| isf_audit_trail › refuses entries for another organisation | passed | 226 |

### tests/integration/lifecycle.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| study lifecycle › a new study starts in its creation status and shows the next steps | passed | 5792 |
| study lifecycle › only administrators and TMF leads change the status | passed | 423 |
| study lifecycle › steps cannot be skipped | passed | 926 |
| study lifecycle › the status cannot be written directly, and only study editors may edit the study record | passed | 708 |
| study lifecycle › moves back and forward with reasons, keeping the history | passed | 4558 |
| study lifecycle › close-out warnings must be acknowledged, and are kept with the step | passed | 2188 |
| study lifecycle › closing is signed and makes the study read-only, with a banner for everyone | passed | 17107 |
| study lifecycle › shows 'inspection in progress' while an inspection session is open | passed | 1023 |
| study lifecycle › archiving is signed and final: no reopening, no further steps | passed | 5288 |

### tests/integration/links-signposts.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| document links (LNK-01..03) › adds several links at once; failures are reported per target | passed | 2117 |
| document links (LNK-01..03) › shows typed links in both directions | passed | 2397 |
| document links (LNK-01..03) › removing needs a reason, keeps history and is audited; another organisation sees nothing | passed | 2908 |
| signposts (SGN-01..02) › files a signpost with a generated page and fulfils the expected document | passed | 4268 |
| signposts (SGN-01..02) › signpost status and reference are irreversible and can't be set directly | passed | 717 |

### tests/integration/mfa.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| two-factor sign-in (PLT-01) › without a factor or a requirement, password sessions work | passed | 667 |
| two-factor sign-in (PLT-01) › an administrator can't require two-factor from a one-factor session (no lock-out) | passed | 371 |
| two-factor sign-in (PLT-01) › enrolling a TOTP factor raises the session to aal2 | passed | 1357 |
| two-factor sign-in (PLT-01) › an account with a factor is refused with a password-only session | passed | 409 |
| two-factor sign-in (PLT-01) › requiring two-factor blocks members without it; the change is audited | passed | 1112 |
| two-factor sign-in (PLT-01) › members can't change the policy | passed | 513 |

### tests/integration/migration-import.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| isolated batch, staging and verification (MIG-01) › only leads open batches | passed | 2051 |
| isolated batch, staging and verification (MIG-01) › registers staged files with their manifest rows; files outside the staging folder are refused | passed | 1984 |
| isolated batch, staging and verification (MIG-01) › the server re-hashes every staged file; users cannot set verification themselves | passed | 3663 |
| dry run, mappings and the exception queue (MIG-02..04) › the dry run reports unmapped values, duplicates and unverified files, and files nothing | passed | 1717 |
| dry run, mappings and the exception queue (MIG-02..04) › saved mappings are reused; the CV maps to its site | passed | 3885 |
| dry run, mappings and the exception queue (MIG-02..04) › reconciliation is refused while exceptions remain | passed | 543 |
| dry run, mappings and the exception queue (MIG-02..04) › exceptions are resolved by excluding with a justification (audited) | passed | 3922 |
| reconciliation and signed acceptance (MIG-05..07) › reconciles counts and hashes item by item | passed | 606 |
| reconciliation and signed acceptance (MIG-05..07) › status can't be forged; any item change undoes the reconciliation | passed | 4264 |
| reconciliation and signed acceptance (MIG-05..07) › acceptance needs the password, then files every ready item with provenance | passed | 6193 |
| reconciliation and signed acceptance (MIG-05..07) › a filed batch is final, and the audit report downloads | passed | 1041 |
| reconciliation and signed acceptance (MIG-05..07) › a later batch with the same file is flagged as a conflict with the live TMF | passed | 3817 |

### tests/integration/milestones.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| milestone types › lists types for every level, with site types tied to statuses | passed | 487 |
| planning and recording milestones › plans a study milestone | passed | 772 |
| planning and recording milestones › rejects a type at the wrong level, a scope from another study, and duplicates | passed | 2145 |
| planning and recording milestones › re-planning needs no reason, but recording an actual date does | passed | 2134 |
| planning and recording milestones › keeps status and actual date consistent | passed | 1201 |
| planning and recording milestones › a CRA can read milestones but not change them; other orgs see nothing | passed | 1653 |
| site status completes site milestones (STU-06) › moving a site to 'selected' achieves Site selected today | passed | 2126 |
| site status completes site milestones (STU-06) › completes an already planned milestone, keeping its planned date | passed | 2232 |
| site status completes site milestones (STU-06) › does not create duplicates or overwrite an achieved date | passed | 2010 |
| site status completes site milestones (STU-06) › the automatic completion is audited with its cause | passed | 3750 |
| site status completes site milestones (STU-06) › the structure tree shows milestones on the site | passed | 995 |
| site status completes site milestones (STU-06) › milestones cannot be deleted or re-pointed | passed | 906 |

### tests/integration/navigator.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| TMF level › a site brings its own country | passed | 203 |
| TMF level › rejects a site or country from another study | passed | 553 |
| TMF level › stamps updated_at on every change | passed | 693 |
| navigator query › needs a session and hides the study from other orgs and non-members | passed | 1563 |
| navigator query › returns live documents plus one Missing row per enabled artifact without a document | passed | 1743 |
| navigator query › tile counts equal the rows the tile returns | passed | 4450 |
| navigator query › filters by tree chips (AND), TMF level and index | passed | 4643 |
| navigator query › searches titles and applies filter rules | passed | 4761 |
| navigator query › sorts and pages with a stable order | passed | 2017 |
| navigator tree › builds My Trial and taxonomy trees from data | passed | 1427 |
| export › exports selected rows as CSV, neutralises formulas, and audits it | passed | 938 |
| document metadata and file access › returns metadata with TMF level, without the storage path | passed | 1037 |
| document metadata and file access › issues a short-lived link that works, and audits downloads | passed | 7911 |
| document metadata and file access › refuses documents without a file or out of reach | passed | 2253 |
| delete from the navigator › needs delete_document and a reason, then drops the row from the grid | passed | 3046 |

### tests/integration/part23.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| document IDs (IDX-05) › every new document gets sponsor-study-site-artifact-sequence | passed | 1242 |
| document IDs (IDX-05) › the ID never changes, not even for the server | passed | 761 |
| document IDs (IDX-05) › the Navigator ID column shows it | passed | 379 |
| title patterns (IDX-06) and the Template Center (STG-06) › a title pattern is saved with the field rules | passed | 715 |
| title patterns (IDX-06) and the Template Center (STG-06) › administrators add templates; the server re-hashes the file | passed | 11688 |
| title patterns (IDX-06) and the Template Center (STG-06) › a template's file can't be changed | passed | 176 |
| title patterns (IDX-06) and the Template Center (STG-06) › Add from template makes a verified intake item with its own file, artifact and suggested title | passed | 8634 |
| title patterns (IDX-06) and the Template Center (STG-06) › users can't fake a template item, and outsiders can't use the template | passed | 1330 |
| title patterns (IDX-06) and the Template Center (STG-06) › a retired template can't be used; templates are never deleted | passed | 1626 |
| derived files (DI-04) › an image gets a PDF rendition; OCR waits for the organisation's switch | passed | 3877 |
| derived files (DI-04) › with OCR on, a scan without a text layer is transcribed and becomes searchable | passed | 4261 |
| derived files (DI-04) › Office files are recorded as unsupported (the original stays the record) | passed | 2063 |
| derived files (DI-04) › downloads are logged; outsiders and direct writes are refused | passed | 2559 |
| training environment (PLT-05) › a study with documents can't switch; an empty one can, with a reason, and it's audited | passed | 2872 |
| training environment (PLT-05) › only an administrator sets a user to training only, never for themselves | passed | 2067 |
| training environment (PLT-05) › a training-only user reaches training studies only, and their new studies are training studies | passed | 536 |
| training environment (PLT-05) › training studies are left out of the portfolio and can't host inspections | passed | 834 |

### tests/integration/part24.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| indexing fields and timeline (IDX-04, IDX-07) › comments take up to 64,000 characters | passed | 1684 |
| indexing fields and timeline (IDX-04, IDX-07) › the milestone must be one of the study's | passed | 756 |
| indexing fields and timeline (IDX-04, IDX-07) › expiry date can be required at intake, and every new field is filed onto the document | passed | 8046 |
| indexing fields and timeline (IDX-04, IDX-07) › changes to the new fields are snapshotted | passed | 536 |
| preview link (IDX-01) › study members get a short link; others don't | passed | 3081 |
| idle sign-out setting (PLT-06) › administrators set it with a reason; everyone reads it | passed | 3341 |
| scheduled integrity re-check (DI-07) › a stored file that no longer matches its hash is flagged and audited | passed | 2001 |
| Super User and Trial Administrator (USR-02, USR-03) › a Super User sees every study but changes nothing | passed | 934 |
| Super User and Trial Administrator (USR-02, USR-03) › a Trial Administrator runs their own studies only, without organisation-wide rights | passed | 795 |
| activity feed (PLT-04) › lists the caller's own background jobs only | passed | 1102 |

### tests/integration/part26.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| duplicate warnings never identify a hidden record (AZB-09) › a same-file match the uploader cannot see only says the file cannot be accepted | passed | 3314 |
| duplicate warnings never identify a hidden record (AZB-09) › a same-name match the uploader cannot see is not reported; a visible one still names the record | passed | 9488 |
| task assignment respects the assignee's scope (AZB-11) › a site-102 QC task can't be given to someone limited to site 101, nor seen by them | passed | 11937 |
| a new file clears the certification (CCP-06) › the certified mark is removed and audited when the file changes | passed | 1343 |
| Collaboration step (WFL-02) › collaboration steps come first and a plan needs a QC step | passed | 1155 |
| Collaboration step (WFL-02) › the CRA completes collaboration without a signature; then Inbound QC opens | passed | 7607 |
| organisation document types (RM-07) › administrators and TMF leads add them with a reason; the record type can't change | passed | 1782 |
| organisation document types (RM-07) › choosing one in intake sets its record type and is filed onto the document | passed | 5775 |
| organisation document types (RM-07) › a retired type can't be chosen | passed | 3148 |
| ingestion API (MIG-10) › only administrators create keys; the key is shown once and its hash never leaves the server | passed | 1556 |
| ingestion API (MIG-10) › a document goes through the signed upload into Document Intake, checked and audited | passed | 3820 |
| ingestion API (MIG-10) › status follows the item; other studies and revoked keys are refused | passed | 2173 |

### tests/integration/part27.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| Trial Administrator (USR-03) › reads documents and decides deletions, but does not upload or submit | passed | 2476 |
| overdue tasks and the header (WFL-07, PLT-03) › an overdue task is notified once, only to people who can work it and see its document | passed | 2089 |
| overdue tasks and the header (WFL-07, PLT-03) › the header counts open and overdue tasks and lists the user's own notifications | passed | 4311 |
| display name, study fields and the Links column (USR-01, STU-01, NAV-05) › a user sets their own display name; others cannot | passed | 365 |
| display name, study fields and the Links column (USR-01, STU-01, NAV-05) › studies carry a product and a sponsor code | passed | 304 |
| display name, study fields and the Links column (USR-01, STU-01, NAV-05) › the Navigator counts each document's active links | passed | 1230 |
| designated certifiers and certification in exports (CCP-02, CCP-05) › only designated certifiers may certify once the study requires it | passed | 6748 |
| designated certifiers and certification in exports (CCP-02, CCP-05) › the export metadata states each file's certification | passed | 3743 |
| per-study thresholds and AI flags on the QC task (HLT-04, QC-06) › a study's own threshold wins over the organisation's | passed | 12377 |
| per-study thresholds and AI flags on the QC task (HLT-04, QC-06) › the reviewer sees the AI pre-QC flags recorded for the document | passed | 1730 |

### tests/integration/part28.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| oversight selection, sample and review tasks (OVS-02/03/04) › Check targeted artifacts counts matching documents and the sample, for quality leads only | passed | 2287 |
| oversight selection, sample and review tasks (OVS-02/03/04) › an activity records rationale type, description, duration, criteria and sample | passed | 1956 |
| oversight selection, sample and review tasks (OVS-02/03/04) › Initiate draws the sample once, shares it among the assignees and freezes the selection | passed | 1681 |
| oversight selection, sample and review tasks (OVS-02/03/04) › reviews record no issue or a finding; a finding raises a query; completion waits for both | passed | 7899 |
| a document's own step plan and Sync with File Plan (WFL-03) › the plan is checked, saved on the intake item and filed onto the document | passed | 11549 |
| a document's own step plan and Sync with File Plan (WFL-03) › submitting uses the document's plan, not the File Plan | passed | 1298 |
| a document's own step plan and Sync with File Plan (WFL-03) › the group task lists each member who could work it (WFL-06) | passed | 1387 |
| a document's own step plan and Sync with File Plan (WFL-03) › Sync with File Plan drops a Draft's own plan, with a reason, audited | passed | 6532 |
| health by zone and artifact, and snapshots per country and site (HLT-03, HLT-06) › TMF Health breaks completeness down by zone and artifact | passed | 5464 |
| health by zone and artifact, and snapshots per country and site (HLT-03, HLT-06) › daily snapshots keep each country's and site's figures and the trend returns them | passed | 1927 |
| signature matrix (SIG-04) › lists every signed or attested action with its meaning; only a migration can change it | passed | 867 |

### tests/integration/part29.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| saved Navigator views (NAV-09) › a user saves, lists, updates and removes their own views; names are unique per user and study | passed | 14495 |
| saved Navigator views (NAV-09) › nobody else can read, change or remove them; removal is soft and stamped by the database | passed | 3260 |
| export follows the column order (NAV-05) › CSV headers come in the order the user chose; without columns every column is exported | passed | 2484 |
| links never show or count hidden records (AZB-05) › a site-limited user sees no link to the other site's record, and the Links count leaves it out | passed | 2743 |
| notifications stay with their reader (AZB-03) › a user lists only their own notices and cannot write or read anyone else's | passed | 1433 |
| risk impact and score in the metadata (RSK-04) › shows the artifact's impact and current score at its location, for roles that see risk | passed | 1588 |
| AI summary with QC flags and metadata (VWR-04) › the summary comes with the pre-QC flags for the file and the record it summarises | passed | 1702 |
| intake email alias when the study is created (STU-01) › is set through the intake-email route with its uniqueness check and reason | passed | 975 |

### tests/integration/part30.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| bulk certification (CCP-07) › checks the request: method, study membership and the password | passed | 6340 |
| bulk certification (CCP-07) › someone who may not certify one document may not certify the batch, and nothing is certified | passed | 3233 |
| bulk certification (CCP-07) › all or nothing: one already-certified document stops the batch and is named | passed | 4504 |
| bulk certification (CCP-07) › one password signs every document separately, each bound to its own file | passed | 3570 |

### tests/integration/part31.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| reading the story › needs a session and hides other organisations' studies | passed | 552 |
| reading the story › lists the country's sites with the eight steps, regulatory approval shared by the country | passed | 1413 |
| reading the story › a filed document nobody claims yet is suggested, not linked (D126) | passed | 2359 |
| linking (D125) › a read-only role cannot link; an editor links with a reason and the event completes | passed | 2881 |
| linking (D125) › refuses a document of another artifact, and a link without a reason | passed | 2775 |
| linking (D125) › expect creates the site's placeholder once, so a later filing fulfils it (D128) | passed | 2572 |
| sequence checks (D127) › flags an initiation report dated before the ethics decision | passed | 2291 |
| unlinking and site restrictions › unlink needs a reason and returns the requirement to open | passed | 6188 |
| unlinking and site restrictions › a user restricted to site 101 sees only site 101 (Part 25) | passed | 1190 |

### tests/integration/part32d.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| release notes with validation impact (D136) › only platform operators record releases, with an IQ result | passed | 684 |
| release notes with validation impact (D136) › records a re-test release and tells every organisation's administrators, not other users | passed | 1515 |
| release notes with validation impact (D136) › every signed-in user reads releases; nobody changes them | passed | 915 |
| evidence-pack requests from /trust (D137) › stores a valid request and refuses incomplete ones and bots | passed | 1062 |
| evidence-pack requests from /trust (D137) › limits requests per network | passed | 1293 |
| evidence-pack requests from /trust (D137) › browsers cannot read the requests | passed | 127 |
| status endpoint (D138) › answers ok without data or version detail | passed | 275 |

### tests/integration/part32e.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| e-signature statement and identity at the first signature of a session (G1, G2) › a signature is refused with signing_identity_required before any password check | passed | 1278 |
| e-signature statement and identity at the first signature of a session (G1, G2) › needs the statement accepted and the right user ID | passed | 1568 |
| e-signature statement and identity at the first signature of a session (G1, G2) › confirms the session, records the acceptance and audits both; the signature then works | passed | 2743 |
| e-signature statement and identity at the first signature of a session (G1, G2) › a new sign-in is a new session: identity again, statement not again | passed | 2286 |
| account lockout (G3) › unknown e-mail and wrong password get the same answer | passed | 1227 |
| account lockout (G3) › locks at the organisation's limit (sign-in and signature failures both count) and tells administrators | passed | 4318 |
| account lockout (G3) › a locked account cannot sign in, not even directly against the authentication service | passed | 317 |
| account lockout (G3) › an administrator unlocks early with a reason; the count starts again | passed | 3780 |
| account lockout (G3) › only administrators of the user's organisation can unlock | passed | 249 |
| password expiry (G4) and changes by the user › an expired password must be replaced at sign-in, in the same request | passed | 3635 |
| password expiry (G4) and changes by the user › changing one's own password needs the current one and is recorded | passed | 2643 |
| password expiry (G4) and changes by the user › 'Forgot password' answers the same for known and unknown addresses | passed | 250 |

### tests/integration/part33b.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| study product type (D148) › new studies are drug studies; the type cannot be written directly | passed | 970 |
| study product type (D148) › needs edit rights and a reason | passed | 887 |
| study product type (D148) › a device study switches the device-only artifacts on, a drug study off; both audited | passed | 2797 |
| plan items by product type (D149) and the device pack (D150) › installs the device pack once; only roles that manage types and the plan may | passed | 1440 |
| plan items by product type (D149) and the device pack (D150) › applying the plan creates device items only for device studies and drug items only for drug studies | passed | 2802 |

### tests/integration/part33c.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| check-out / check-in (D151) › only people who may upload can check out; the lock columns cannot be written directly | passed | 732 |
| check-out / check-in (D151) › checks out with a note; others see who holds it | passed | 2579 |
| check-out / check-in (D151) › nobody else can change the document while it is checked out; the holder can | passed | 2518 |
| check-out / check-in (D151) › a new file from the holder checks the document in, audited | passed | 3639 |
| check-out / check-in (D151) › an administrator releases someone else's check-out with a reason | passed | 2089 |
| check-out / check-in (D151) › the holder must check in before the status changes | passed | 1636 |

### tests/integration/part35.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| platform invitations are leadership only (D159) › refuses a study role at platform level and points to the study | passed | 519 |
| platform invitations are leadership only (D159) › accepts a leadership role | passed | 936 |
| study invitations (D160) › only user managers can invite; another organisation's study is not found | passed | 1128 |
| study invitations (D160) › refuses leadership roles and leadership accounts at study level | passed | 1127 |
| study invitations (D160) › refuses an email from another organisation | passed | 540 |
| study invitations (D160) › a new person invited to one study sees only that study, and lands in it | passed | 3596 |
| study invitations (D160) › an existing study user is added to one more study, keeping their role; not twice | passed | 1916 |
| study invitations (D160) › the team list shows members and leadership (read-only), not CRO staff | passed | 692 |
| study invitations (D160) › removing a member from a study ends their access to it, with a reason | passed | 1057 |
| study invitations (D160) › study users cannot add themselves to a study by writing the table | passed | 325 |
| access summary (D165) › shows all studies for leadership, the studies of a study user, and none for a user with no study | passed | 649 |

### tests/integration/placeholders.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| completeness and statuses › before any placeholder, every enabled artifact without a document is Missing | passed | 1075 |
| completeness and statuses › acceptance: one placeholder at a site with two Final documents takes it from 100% to 67% | passed | 3513 |
| completeness and statuses › once the study has placeholders, unplanned artifacts no longer count as Missing | passed | 973 |
| completeness and statuses › a placeholder past its due date is Missing; a document without a file is Incomplete | passed | 2981 |
| fulfilment › filing a matching document fulfils the placeholder; deleting it opens it again | passed | 2243 |
| fulfilment › a new placeholder takes an already-filed matching document that fulfils nothing | passed | 1196 |
| fulfilment › manual link and unlink need a reason and the same artifact | passed | 3765 |
| managing placeholders › needs edit_study, a visible study and an enabled artifact | passed | 1842 |
| managing placeholders › edits descriptive fields with a reason, and can't fulfil by editing | passed | 1273 |
| managing placeholders › cancels with a reason; cancelled placeholders don't count | passed | 3819 |
| eTMF plan › only quality leads change the plan; it validates the milestone level | passed | 766 |
| eTMF plan › apply creates untriggered items; a milestone creates its items; repeating creates nothing new | passed | 4429 |
| eTMF plan › users can't create plan placeholders or set their origin directly | passed | 221 |
| Expected Artifacts view and legacy table › groups counts by zone, section and artifact with completeness | passed | 1211 |
| Expected Artifacts view and legacy table › the legacy expected_documents table is closed to users | passed | 128 |

### tests/integration/portfolio.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| portfolio › is for administrators, sponsor admins and TMF leads only | passed | 422 |
| portfolio › rolls up every study of the organisation and nothing else | passed | 1076 |
| portfolio › shows lagging countries and sites at risk | passed | 762 |
| portfolio › exports to Excel and audits the export | passed | 1022 |

### tests/integration/post-filing.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| delete (OPS-01/02) and recycle bin (OPS-03) › a Draft is deleted with a coded reason and comment; restored with a reason | passed | 3312 |
| delete (OPS-01/02) and recycle bin (OPS-03) › restore is refused after 180 days | passed | 2654 |
| delete (OPS-01/02) and recycle bin (OPS-03) › a Final document needs a request approved by someone else with an electronic signature | passed | 9341 |
| delete (OPS-01/02) and recycle bin (OPS-03) › the requester can't approve their own request; requests can be withdrawn or rejected | passed | 8385 |
| reclassify (OPS-04) › a Document in QC goes back to Draft and its task is cancelled | passed | 3140 |
| reclassify (OPS-04) › a Final document needs approve rights and a password, and records an attestation | passed | 4984 |
| revision requests (OPS-05) and version history (OPS-06) › Final metadata can't be edited directly | passed | 890 |
| revision requests (OPS-05) and version history (OPS-06) › File as Final applies metadata with an attestation and keeps the old values | passed | 4211 |
| revision requests (OPS-05) and version history (OPS-06) › Start collaboration returns to Draft; a new file is verified and the old one stays viewable | passed | 9348 |
| archive › an archived Final document can be restored to Approved | passed | 1513 |

### tests/integration/qc-api.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| submit and task lists › needs a session, the permission and a visible document | passed | 929 |
| submit and task lists › submits, and the task shows in the approvers' My Tasks but not the submitter's | passed | 4668 |
| task screen and Confirm & Close › shows metadata, reasons and controls, and hides it from other organisations | passed | 3717 |
| task screen and Confirm & Close › refuses a wrong password and audits the attempt | passed | 1431 |
| task screen and Confirm & Close › refuses someone who can't work the task before asking for a password | passed | 362 |
| task screen and Confirm & Close › validates a rejection | passed | 290 |
| task screen and Confirm & Close › accepts with the right password and shows the signature on the timeline | passed | 2841 |
| task screen and Confirm & Close › can't decide a closed task | passed | 367 |
| reject, reassign, return › rejects with coded reasons; the timeline shows the reason labels | passed | 2443 |
| reject, reassign, return › reassigns to a named approver, with a reason; CRAs can't | passed | 4954 |
| reject, reassign, return › returns a document for rework with a reason | passed | 2545 |
| QC configuration › everyone in the org can read it; only quality leads change it | passed | 1134 |
| QC configuration › switching to electronic signatures changes what QC decisions record | passed | 4523 |
| QC configuration › sets an artifact's File Plan and uses it for new submissions | passed | 4096 |
| QC configuration › adds and retires reasons with a reason for the change | passed | 1667 |

### tests/integration/qc-workflow.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| configuration › a new organisation gets the 14 Appendix B quality reasons | passed | 189 |
| configuration › only quality leads change QC reasons | passed | 379 |
| configuration › with no File Plan, a document gets one Inbound QC step | passed | 147 |
| status changes only through the workflow › blocks approving, submitting or rejecting by editing the document | passed | 1453 |
| status changes only through the workflow › blocks creating a document that is already Approved | passed | 233 |
| status changes only through the workflow › users cannot create or close tasks, decisions or signatures themselves | passed | 692 |
| submit for QC › a Draft with a file moves to Under Review with an Inbound QC task due in 5 days | passed | 934 |
| submit for QC › refuses roles without submit, documents without a file, and non-Draft documents | passed | 1117 |
| QC decisions › need a fresh, single-use re-authentication of the same user | passed | 3172 |
| QC decisions › accept records an attestation linked to the reviewed file version and approves the document | passed | 1659 |
| QC decisions › signatures and decisions cannot be changed or removed | passed | 530 |
| QC decisions › reject needs coded reasons and a comment, returns the document, and resubmission starts a new cycle | passed | 2978 |
| QC decisions › follows a two-step File Plan and honours the step's role | passed | 1670 |
| QC decisions › a task can't be completed once the file has changed | passed | 713 |
| closing tasks outside a decision › return for rework cancels the open task and sends the document back to Draft | passed | 851 |
| closing tasks outside a decision › deleting a document cancels its task; restoring it brings it back as Draft | passed | 676 |

### tests/integration/reference-study.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| PQ: synthetic reference study (hand-calculated expected values) › Navigator tiles and completeness match (PLC-06, NAV-03) | passed | 3006 |
| PQ: synthetic reference study (hand-calculated expected values) › each site and each country computes the same way (drill-down, HLT-03) | passed | 12637 |
| PQ: synthetic reference study (hand-calculated expected values) › health indicators match: completeness, critical missing, overdue expected artifacts | passed | 2429 |
| PQ: synthetic reference study (hand-calculated expected values) › risk counts every open expected artifact once (RSK-01, RSK-03) | passed | 958 |

### tests/integration/reports-exports.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| user-management audit (RPT-01) › a role change is written to the audit trail by the database, with old and new values | passed | 568 |
| user-management audit (RPT-01) › study membership changes are audited too | passed | 431 |
| reports (RPT-02/03) › lists the catalogue with what the caller may run | passed | 735 |
| reports (RPT-02/03) › every report downloads as Excel for a TMF Lead, and is audited | passed | 6068 |
| reports (RPT-02/03) › Document Activities lists the study's document actions with taxonomy columns | passed | 958 |
| reports (RPT-02/03) › User Management shows the role change | passed | 720 |
| reports (RPT-02/03) › Timeliness reports durations against thresholds and expiry | passed | 957 |
| reports (RPT-02/03) › refuses a CRA the audit-trail reports, and bad or reversed dates | passed | 3401 |
| reports (RPT-02/03) › the Navigator exports to Excel (EXP-01) | passed | 1022 |
| ZIP export jobs (EXP-02/04) › builds a ZIP of Final documents in taxonomy folders with metadata and hashes | passed | 7724 |
| ZIP export jobs (EXP-02/04) › all current documents includes drafts | passed | 7847 |
| ZIP export jobs (EXP-02/04) › another organisation cannot download it; an expired export is gone | passed | 1278 |
| ZIP export jobs (EXP-02/04) › users cannot write export jobs directly | passed | 375 |
| audit trail review (RPT-01, REG-02) › roles with view_audit_trail read the organisation's trail; others only their own; never another organisation | passed | 440 |

### tests/integration/retention-archive.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| retention (RET-01) › the organisation default applies until the study has its own; changes need a reason and are audited | passed | 7153 |
| legal holds (RET-02) › a CRA cannot place a hold | passed | 304 |
| legal holds (RET-02) › a document hold blocks deletion until released | passed | 2012 |
| legal holds (RET-02) › a study hold blocks deletion until released | passed | 1670 |
| legal holds (RET-02) › a tenant hold blocks deletion until released | passed | 1625 |
| legal holds (RET-02) › holds are listed and audited; another organisation cannot release them | passed | 2670 |
| close-out (RET-03) and archive / transfer packages (RET-04/05) › an archive needs a closed study; a transfer needs a recipient | passed | 7685 |
| close-out (RET-03) and archive / transfer packages (RET-04/05) › closing needs the study in close-out first (Part 18) | passed | 3969 |
| close-out (RET-03) and archive / transfer packages (RET-04/05) › closing needs the right password and permission | passed | 2825 |
| close-out (RET-03) and archive / transfer packages (RET-04/05) › closes with a signature, cancels open tasks and records a final snapshot | passed | 5715 |
| close-out (RET-03) and archive / transfer packages (RET-04/05) › a closed study is read-only, even for direct database writes | passed | 1867 |
| close-out (RET-03) and archive / transfer packages (RET-04/05) › builds a signed archive package with every version, audit trail, signatures and manifest | passed | 9046 |
| close-out (RET-03) and archive / transfer packages (RET-04/05) › a transfer package carries the signed transfer record | passed | 5165 |
| close-out (RET-03) and archive / transfer packages (RET-04/05) › reopens with a signature; the study is editable again | passed | 2905 |

### tests/integration/risk-oversight.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| explainable risk (RSK-01..03, RSK-05) › scores each artifact as Σ weight × events × impact, and explains it | passed | 1186 |
| explainable risk (RSK-01..03, RSK-05) › rolls up by zone, country, site and owner with the factor counts | passed | 851 |
| explainable risk (RSK-01..03, RSK-05) › weights are configurable (0 disables a factor) by quality leads only, with a reason | passed | 3196 |
| explainable risk (RSK-01..03, RSK-05) › is study-scoped and the Risk Score report downloads | passed | 1405 |
| oversight activities (OVS-01) › quality leads create activities with OVS numbers; others cannot | passed | 2830 |
| oversight activities (OVS-01) › completion can't be written directly; it needs an assignee's or lead's signature | passed | 5542 |
| oversight activities (OVS-01) › cancelling needs a reason and is final | passed | 1526 |

### tests/integration/route-security.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| retired routes › the old change-password and notification-preferences routes are gone | passed | 9 |
| admin password reset (Part 32e D145: a link to the user, never a password the admin knows) › requires a signed-in administrator | passed | 1511 |
| admin password reset (Part 32e D145: a link to the user, never a password the admin knows) › cannot reach users in another organisation | passed | 3821 |
| admin password reset (Part 32e D145: a link to the user, never a password the admin knows) › sends a link within the organisation, is audited, and leaves the password unchanged | passed | 8054 |
| admin password reset (Part 32e D145: a link to the user, never a password the admin knows) › an admin cannot reset their own password here | passed | 363 |
| notification preferences › always apply to the caller and the caller's organisation | passed | 1378 |
| notification preferences › require sign-in | passed | 3 |
| sign-up links › only platform admins can create them; the old browser secret no longer works | passed | 1316 |
| sign-up links › visitors cannot list or edit tokens, but can check and use the one they hold | passed | 1025 |
| scheduled jobs › reject 'Bearer undefined' when CRON_SECRET is not configured | passed | 20 |

### tests/integration/security-baseline.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| documents: organisation isolation › the owning org can read its document | passed | 260 |
| documents: organisation isolation › another org cannot see it | passed | 118 |
| documents: organisation isolation › anonymous visitors see no documents | passed | 154 |
| documents: organisation isolation › nobody can hard-delete a document, even its own org | passed | 322 |
| audit trail: append-only › a user can write their own audit entry, and it is hash-chained | passed | 137 |
| audit trail: append-only › a user cannot write an entry in someone else's name | passed | 134 |
| audit trail: append-only › entries cannot be edited | passed | 349 |
| audit trail: append-only › entries cannot be deleted | passed | 227 |
| storage: files are private › the uploader can download their file | passed | 611 |
| storage: files are private › anonymous visitors cannot list or download it | passed | 228 |
| storage: files are private › another org cannot list or download it | passed | 4595 |
| storage: files are private › anonymous cannot upload to Documents | passed | 133 |
| storage: files are private › anonymous cannot upload to isf-documents | passed | 126 |
| storage: files are private › anonymous cannot upload to participant-resources | passed | 122 |
| storage: files are private › a user cannot upload into another org's folder | passed | 150 |

### tests/integration/server-timestamps.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| documents › stamps approval time and approver from the server | passed | 10650 |
| documents › does not let created_at be changed | passed | 3068 |
| documents › stamps deletion time and deleter, and still allows restore | passed | 8147 |
| documents › leaves service-role writes (imports) alone | passed | 714 |
| audit trail › uses server time and the signed-in user's email | passed | 2521 |
| audit trail › refuses rows for another organisation's chain | passed | 370 |
| document metadata versions › stamps the change time and author | passed | 299 |
| document metadata versions › cannot be changed or removed by users | passed | 465 |

### tests/integration/site-access.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| setting site access › only administrators and TMF leads limit a member, to sites of the study, with a reason | passed | 3572 |
| what a site-restricted member sees › their site, their site's country and study level; nothing else | passed | 1448 |
| what a site-restricted member sees › the Navigator counts only what they can see | passed | 680 |
| what a site-restricted member sees › file versions and stored files follow the document | passed | 1385 |
| what a site-restricted member sees › text search does not reveal other sites' documents | passed | 453 |
| what a site-restricted member can file › intake items can't be moved to another site; filing works only at their site | passed | 7929 |
| what a site-restricted member can file › their documents can't be moved to another site or level | passed | 720 |
| what lifts the restriction › a whole-study access grant | passed | 511 |
| what lifts the restriction › clearing the sites gives the whole study back | passed | 975 |

### tests/integration/site-invitations.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| site invitations › the old Site360 invite routes are retired | passed | 13 |
| site invitations › a site coordinator can invite site staff, and the link leads to Site360 | passed | 3404 |
| site invitations › site managers cannot grant sponsor-side or administrator roles | passed | 1841 |
| site invitations › other site staff cannot invite | passed | 438 |

### tests/integration/study-structure.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| directory: parties and persons › an admin can add an organisation | passed | 647 |
| directory: parties and persons › a CRA cannot manage the directory | passed | 372 |
| directory: parties and persons › rejects duplicates and bad values | passed | 907 |
| directory: parties and persons › organisations are invisible to other tenants | passed | 472 |
| directory: parties and persons › the client cannot choose the tenant | passed | 186 |
| directory: parties and persons › people: duplicate email in the same org is rejected | passed | 914 |
| directory: parties and persons › updates use optimistic locking | passed | 1933 |
| study structure › adds a country, and rejects the same country twice | passed | 1368 |
| study structure › adds a site in that country | passed | 715 |
| study structure › rejects a site using another org's institution | passed | 645 |
| study structure › rejects a site whose country belongs to a different study | passed | 709 |
| study structure › links an organisation to the study and adds a PI at the site | passed | 2182 |
| study structure › rejects a contact scoped to another study's site | passed | 679 |
| study structure › returns the study as a tree | passed | 864 |
| study structure › a study member without edit rights can read but not change it | passed | 969 |
| study structure › other organisations get 404, as do unknown and malformed ids | passed | 1956 |
| study structure › a site status change needs a reason and is audited with before/after values | passed | 3514 |
| study structure › a country status change needs a reason | passed | 602 |
| study structure › ends a contact role instead of deleting it | passed | 1479 |
| study structure › another org cannot read study_countries rows directly | passed | 205 |
| study structure › another org cannot read study_sites rows directly | passed | 218 |
| study structure › another org cannot read contact_roles rows directly | passed | 205 |
| study structure › another org cannot read study_parties rows directly | passed | 188 |
| study structure › another org cannot add rows to this study directly | passed | 127 |
| study structure › structure rows cannot be hard-deleted or moved to another study | passed | 393 |
| configuration › lists contact role types for signed-in users only | passed | 473 |
| configuration › the database role/permission matrix matches lib/permissions.ts | passed | 150 |
| configuration › new roles get can_delete from their role, not a blanket default | passed | 121 |

### tests/integration/taxonomy-migration.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| taxonomy version migration (RM-04/05) › studies are pinned to a version; the version can't be changed directly | passed | 1524 |
| taxonomy version migration (RM-04/05) › planning gives an impact report: mapped, split choices, retired and unmapped | passed | 1506 |
| taxonomy version migration (RM-04/05) › execution is refused while documents are unmapped or splits undecided | passed | 4283 |
| taxonomy version migration (RM-04/05) › executes with a signature: mapped view created, study re-pinned, filed records unchanged | passed | 2183 |
| taxonomy version migration (RM-04/05) › an executed migration can't be cancelled or run again | passed | 1610 |

### tests/integration/taxonomy.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| reference data › the database holds exactly the model in lib/taxonomy (code and data cannot drift) | passed | 716 |
| reference data › users can read the taxonomy but cannot change it | passed | 549 |
| reference data › milestone types are mapped to the model's milestone events | passed | 126 |
| /api/v1/taxonomy › requires a login | passed | 5 |
| /api/v1/taxonomy › returns the full model with sub-artifacts | passed | 814 |
| /api/v1/taxonomy › filters to the investigator site file view | passed | 1629 |
| study configuration (tmf_config) › is seeded on the server from the model, once | passed | 965 |
| study configuration (tmf_config) › another organisation cannot seed, read or change it | passed | 290 |
| study configuration (tmf_config) › duplicate entries are impossible | passed | 225 |
| study configuration (tmf_config) › only users with edit rights can disable artifacts; changes are audited; nothing is deleted | passed | 1050 |
| documents › are linked to the permanent artifact, and relinked when re-filed | passed | 4773 |

### tests/integration/tmf-exchange.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| TMF exchange export (MIG-09) › only TMF Leads and administrators can export an exchange package | passed | 784 |
| TMF exchange export (MIG-09) › builds <TRANSFERID>/exchange.xml that validates against the published XSD | passed | 5003 |
| TMF exchange export (MIG-09) › the official example and broken files are judged by the same rules | passed | 27 |
| TMF exchange import (MIG-09) › loads the package into an isolated batch; files are integrity-checked and staged | passed | 13811 |
| TMF exchange import (MIG-09) › a clean package passes verification and the dry run with artifacts, site and country mapped | passed | 7964 |

### tests/integration/zone-permissions.test.ts — PASS
Requirements: (none cited)

| Test | Result | ms |
|---|---|---|
| per-zone permissions and blinding (USR-05/06, REG-07) › with no grants the study is open, but blinded documents stay hidden | passed | 1938 |
| per-zone permissions and blinding (USR-05/06, REG-07) › only access managers grant; Read-only on a zone hides the others and blocks edits | passed | 7022 |
| per-zone permissions and blinding (USR-05/06, REG-07) › Contribute allows edits; creating in a zone without Contribute is refused | passed | 6496 |
| per-zone permissions and blinding (USR-05/06, REG-07) › Unblinded Contribute needs a second approver before blinded documents show | passed | 2737 |
| per-zone permissions and blinding (USR-05/06, REG-07) › only Unblinded Contribute changes blinding, through the audited action | passed | 2640 |
| per-zone permissions and blinding (USR-05/06, REG-07) › revoking removes access | passed | 1358 |

## End-to-end scripts (run against `next dev -p 3100` with .env.dev; record results separately)
- [ ] tests/e2e/ai.mjs
- [ ] tests/e2e/amendments.mjs
- [ ] tests/e2e/archive.mjs
- [ ] tests/e2e/bulk-import.mjs
- [ ] tests/e2e/cro-access.mjs
- [ ] tests/e2e/fields-annotations.mjs
- [ ] tests/e2e/health.mjs
- [ ] tests/e2e/hierarchy.mjs
- [ ] tests/e2e/inspection.mjs
- [ ] tests/e2e/intake.mjs
- [ ] tests/e2e/lifecycle.mjs
- [ ] tests/e2e/migration.mjs
- [ ] tests/e2e/navigator.mjs
- [ ] tests/e2e/part14-filing.mjs
- [ ] tests/e2e/part23.mjs
- [ ] tests/e2e/part24.mjs
- [ ] tests/e2e/part26.mjs
- [ ] tests/e2e/part27.mjs
- [ ] tests/e2e/part28.mjs
- [ ] tests/e2e/part29.mjs
- [ ] tests/e2e/part30.mjs
- [ ] tests/e2e/part31.mjs
- [ ] tests/e2e/part32d.mjs
- [ ] tests/e2e/part32e.mjs
- [ ] tests/e2e/part33.mjs
- [ ] tests/e2e/part34.mjs
- [ ] tests/e2e/part35.mjs
- [ ] tests/e2e/placeholders.mjs
- [ ] tests/e2e/portfolio.mjs
- [ ] tests/e2e/post-filing.mjs
- [ ] tests/e2e/qc.mjs
- [ ] tests/e2e/reports.mjs
- [ ] tests/e2e/risk.mjs
- [ ] tests/e2e/screens.mjs
- [ ] tests/e2e/signing.mjs
- [ ] tests/e2e/site-access.mjs
- [ ] tests/e2e/smoke.mjs
