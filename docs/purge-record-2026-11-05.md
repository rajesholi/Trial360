# PROD test-data purge — record, 2026-11-05

## Decision
- **Decided by:** Rohit Godiya (owner, platform admin), in a Claude Code session on 2026-11-05.
- **Instruction:** permanently delete every organisation, document, account and user on PROD that was test data,
  keeping only the first client, organisation **Bridge** (Dr. Sushma Ankala, drsushma2717@gmail.com), and the
  platform admin login **rohit.godiyaa@gmail.com**. Owner confirmed DEMO, NGMC and IST were also test data.
- **Options offered and declined:** retiring instead of deleting (flag test orgs, deactivate users, block sign-in,
  keep audit/document/signature rows). The owner chose permanent deletion.
- **Rule exception:** project Rule 9 ("soft delete only") and the append-only audit trail were set aside for this
  one purge, by the owner, for **test data only**. No client data was deleted. The guard-rail hook was given a
  one-file exception for `scripts/purge-2026-11-05/purge.sql`, which was removed again the same day.

## Backup (taken before any change)
`C:\Users\rohit\Desktop\trial360-prod-backup-2026-11-05\` (owner's machine, not in the repo):
- `tables\*.json`: every row of every public table (189 tables, 7,760 rows), taken with
  `scripts/purge-2026-11-05/backup-prod.mjs`;
- `auth_users.json`: all 21 accounts (Supabase admin API; no password hashes);
- `storage\…`: all 58 stored files (Documents 52, isf-documents 6);
- `SUMMARY.json` and `PURGE_RESULT.json`: the backup and purge results.

## Method
1. Rehearsed on DEV with a stand-in organisation (268 documents, 2 users), ending in **rollback**. It deleted
   270,598 rows and 4,486 accounts, all checks passed, and DEV was unchanged afterwards.
2. Dry run on PROD (same file, ending in rollback): 5,496 rows, 19 accounts, all checks passed.
3. Real run on PROD (`purge.sql`, one transaction): **5,496 rows and 19 accounts deleted**, matching the dry run.
   The transaction would have rolled back if Bridge or the admin were missing, if any Bridge row changed,
   if any row was left pointing at a deleted parent, or if any deleted account still had data pointing at it.
4. Stored files (`purge-storage.mjs`): 57 removed, 1 kept (Bridge's, under its organisation folder).
5. The hook exception was removed; the hook now also blocks `session_replication_role`, `DISABLE TRIGGER` and
   DELETEs built at run time on PROD (a gap found while preparing this purge).

## What was deleted (PROD)
| Group | Rows |
|---|---|
| Organisations | 32 (all except Bridge) |
| Accounts (auth.users) | 19 (all except the admin and Dr. Sushma) |
| Audit trail (TMF360) | 544 (Bridge's 6 kept; its hash chain is untouched) |
| Documents / file versions / text / renditions | 28 / 28 / 18 / 2 |
| E-signature events / QC decisions | 5 / 5 |
| ISF records / ISF audit / ISF index items | 2 / 10 / 800 |
| Studies | 19 (Bsk2717 kept) |
| Per-org configuration (tmf_config, qc_reasons, health snapshots…) | ≈3,600 |
| Sales leads: TMF360 demo requests / Site360 demo requests / sign-up links | 7 / 10 / 13 + 18 (Dr. Sushma's kept) |
| Messaging, sign-in attempts, re-auth proofs, other user rows | ≈80 |
Full per-table list: `PURGE_RESULT.json` in the backup folder.

## State after (verified)
- Organisations: Bridge only. Accounts: drsushma2717@gmail.com, rohit.godiyaa@gmail.com.
- Platform admin: rohit.godiyaa@gmail.com (admin login only; it no longer has an organisation, so `/platform`
  shows no workspace for it).
- Study Bsk2717; 0 documents; 6 audit entries; 1 demo request; 1 sign-up link; 1 stored file.

## Effects to note
- Validation reports and screenshots made before 2026-11-05 that show PROD data (e.g. study T003, org "Jana")
  are now historical records; the data they show no longer exists on PROD.
- The old IDs in CLAUDE.md were replaced.
- A restore, if ever needed, is from the backup folder above (rows by table, then files). It is not automatic.
